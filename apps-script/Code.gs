/**
 * Fertilizer Price Desk - Google Apps Script API
 *
 * SECURITY MODEL
 * - React obtains a Google ID token using Google Identity Services.
 * - Every API request sends that ID token to this endpoint.
 * - This script validates the token with Google's tokeninfo endpoint and
 *   checks the email against AuthorizedUsers before returning or changing data.
 * - Deploy the web app to execute as the spreadsheet owner. The web app URL is
 *   not a secret; access is enforced by token validation + the allowlist.
 *
 * Configure SPREADSHEET_ID and GOOGLE_CLIENT_ID before deployment.
 */
const SPREADSHEET_ID = '1FRwKOmD_61o-qt2s6bbUaO9bdBsCm-g_diu7uUYvYEk';
const GOOGLE_CLIENT_ID = '830642269391-rkud28539q4jct107oo9s17vu6fbsll5.apps.googleusercontent.com';

const TABS = {
  Config: ['configKey', 'configValue'],
  AuthorizedUsers: ['email', 'role', 'status', 'createdAt'],
  Companies: ['companyId', 'companyName', 'active'],
  Products: ['productId', 'technicalName', 'unit'],
  BillingProducts: [
    'productId', 'productName', 'technicalName', 'productCompany', 'priceInclGst', 'gst',
    'priceExclGst', 'hsnCode', 'size', 'category', 'compoundKey',
    'createdAt', 'updatedAt', 'active'
  ],
 CompanyPrices: [
   'recordId', 'companyId', 'productId', 'tradeName',
   'packSize', 'packUnit', 'price', 'gst', 'mrp',
   'effectiveDate', 'batchId', 'active',
   'priceExclGst', 'priceInclGst', 'comments'
 ],

 PriceHistory: [
   'recordId', 'companyId', 'productId', 'tradeName',
   'packSize', 'packUnit', 'price', 'gst', 'mrp',
   'effectiveDate', 'batchId', 'priceExclGst', 'priceInclGst', 'comments'
 ],
  ImportBatches: ['batchId', 'companyId', 'fileNames', 'importedAt', 'approvedAt', 'status', 'recordCount'],
  ImportDetails: ['detailId', 'batchId', 'sourceFile', 'sourceSheet', 'sourceRow', 'rawJson', 'status']
};

function doGet() {
  return json_({ ok: true, data: { service: 'Fertilizer Price Desk API', version: '0.2.0', authRequired: isLoginRequired_() } });
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (body.action === 'getAppConfig') {
      return json_({
        ok: true,
        data: {
          loginRequired: isLoginRequired_(),
          hideImportApprovalDirectUrl: isConfigEnabled_('HIDE_IMPORT_APPROVAL_DIRECT_URL', true)
        }
      });
    }
    const loginRequired = isLoginRequired_();
    let user;
    if (body.idToken) {
      user = authenticateRequest_(body.idToken);
    } else {
      if (loginRequired) throw new Error('Google sign-in is required.');
      user = { email: '', role: 'GUEST' };
    }
    let data;
    switch (body.action) {
      case 'authenticate':
        data = { email: user.email, role: user.role };
        break;
      case 'listCompanies':
        data = readRows_('Companies');
        break;
      case 'listCompanyPrices':
        data = readRows_('CompanyPrices').filter(r => isTrue_(r.active));
        break;
      case 'listPriceHistory':
        data = readRows_('PriceHistory');
        break;
      case 'getProductCatalog':
        data = getProductCatalog_();
        break;
      case 'listBillingProducts':
        data = readRows_('BillingProducts').filter(row => row.active === '' || isTrue_(row.active));
        break;
      case 'saveBillingProduct':
        if (user.role === 'GUEST') {
          if (loginRequired) throw new Error('Guest product updates are disabled while login is required.');
        } else {
          requireAdmin_(user);
        }
        data = saveBillingProduct_(body.product);
        break;
      case 'syncMissingProducts':
        requireAdmin_(user);
        data = syncMissingProducts_();
        break;
      case 'replaceCompanyPrices':
        if (user.role === 'GUEST') {
          if (loginRequired || isConfigEnabled_('HIDE_IMPORT_APPROVAL_DIRECT_URL', true)) {
            throw new Error('Guest price-list approval is disabled by application configuration.');
          }
        } else {
          requireAdmin_(user);
        }
        data = replaceCompanyPrices_(body);
        break;
      case 'deleteCompanyPriceList':
        requireAdmin_(user);
        data = deleteCompanyPriceList_(body.companyId);
        break;
      default:
        throw new Error('Unsupported action');
    }
    return json_({ ok: true, data });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

/** Run once from the Apps Script editor after setting the spreadsheet ID. */
function setupSheets() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  Object.keys(TABS).forEach(name => {
    let sheet = ss.getSheetByName(name) || ss.insertSheet(name);
    ensureSheetSchema_(sheet, TABS[name]);
  });
  ensureConfigDefaults_(ss.getSheetByName('Config'));
  migrateBillingProductTechnicalNames_(ss.getSheetByName('BillingProducts'));
  migrateLegacyProducts_(ss.getSheetByName('Products'));
  migrateLegacyPrices_(ss.getSheetByName('CompanyPrices'));
  migrateLegacyPrices_(ss.getSheetByName('PriceHistory'));
  Logger.log('Initialized spreadsheet: ' + ss.getUrl());
  Logger.log('Tabs: ' + ss.getSheets().map(s => s.getName()).join(', '));
}

function migrateBillingProductTechnicalNames_(sheet) {
  const headers = getHeaders_(sheet, TABS.BillingProducts);
  const technicalNameIndex = headers.indexOf('technicalName');
  const productNameIndex = headers.indexOf('productName');
  const categoryIndex = headers.indexOf('category');
  if (sheet.getLastRow() < 2) return;
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues();
  rows.forEach((row, index) => {
    if (String(row[categoryIndex] || '').trim() === 'Fertilizer' &&
        !String(row[technicalNameIndex] || '').trim()) {
      sheet.getRange(index + 2, technicalNameIndex + 1).setValue(row[productNameIndex]);
    }
  });
}

function ensureConfigDefaults_(sheet) {
  const rows = readRows_('Config');
  const keys = new Set(rows.map(row => String(row.configKey || '').trim().toUpperCase()));
  const defaults = [
    ['LOGIN_REQUIRED', 'TRUE'],
    ['HIDE_IMPORT_APPROVAL_DIRECT_URL', 'TRUE']
  ];
  const missing = defaults
    .filter(([key]) => !keys.has(key))
    .map(([configKey, configValue]) => ({ configKey, configValue }));
  appendRows_(sheet, TABS.Config, missing);
}

function isLoginRequired_() {
  return isConfigEnabled_('LOGIN_REQUIRED', true);
}

function isConfigEnabled_(key, defaultValue) {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheet = ss.getSheetByName('Config');
  if (!sheet || sheet.getLastRow() < 2) return defaultValue;
  const rows = readRows_('Config');
  const setting = rows.find(row => String(row.configKey || '').trim().toUpperCase() === key);
  if (!setting) return defaultValue;
  const configValue = setting.configValue === null || setting.configValue === undefined
    ? ''
    : String(setting.configValue).trim().toUpperCase();
  if (configValue === 'TRUE') return true;
  if (configValue === 'FALSE') return false;
  return defaultValue;
}

function ensureSheetSchema_(sheet, expectedHeaders) {
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (!lastRow || !lastColumn) {
    sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
    return;
  }

  const data = sheet.getRange(1, 1, lastRow, lastColumn).getValues();
  const existingHeaders = data[0].map(value => String(value || '').trim());
  const headers = expectedHeaders.concat(existingHeaders.filter(header => header && !expectedHeaders.includes(header)));
  if (headers.length === existingHeaders.length && headers.every((header, index) => header === existingHeaders[index])) return;

  const sourceIndexes = headers.map(header => existingHeaders.indexOf(header));
  const reorderedData = [headers].concat(data.slice(1).map(row =>
    sourceIndexes.map(index => index < 0 ? '' : row[index])
  ));
  sheet.getRange(1, 1, reorderedData.length, headers.length).setValues(reorderedData);
}

function migrateLegacyPrices_(sheet) {
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const legacyPriceCol = headers.indexOf('price');
  const priceExclGstCol = headers.indexOf('priceExclGst');
  if (legacyPriceCol < 0 || priceExclGstCol < 0 || sheet.getLastRow() < 2) return;

  const rowCount = sheet.getLastRow() - 1;
  const legacyPrices = sheet.getRange(2, legacyPriceCol + 1, rowCount, 1).getValues();
  const explicitPrices = sheet.getRange(2, priceExclGstCol + 1, rowCount, 1).getValues();
  sheet.getRange(2, priceExclGstCol + 1, rowCount, 1).setValues(explicitPrices.map((row, index) => [
    row[0] === '' ? legacyPrices[index][0] : row[0]
  ]));
}

/**
 * Verifies Google's signed ID token through Google's tokeninfo endpoint.
 * The email supplied by the browser is never trusted; it is read from the
 * verified token response and checked against the AuthorizedUsers sheet.
 */
function authenticateRequest_(idToken) {
  if (!idToken || typeof idToken !== 'string') throw new Error('Google sign-in is required.');
  if (SPREADSHEET_ID.indexOf('PASTE_') === 0 || GOOGLE_CLIENT_ID.indexOf('PASTE_') === 0) {
    throw new Error('Apps Script is not configured. Set SPREADSHEET_ID and GOOGLE_CLIENT_ID in Code.gs.');
  }

  const url = 'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken);
  const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (response.getResponseCode() !== 200) throw new Error('Google sign-in token is invalid or expired. Please sign in again.');
  const claims = JSON.parse(response.getContentText());
  const now = Math.floor(Date.now() / 1000);
  const issuerOk = claims.iss === 'accounts.google.com' || claims.iss === 'https://accounts.google.com';
  if (claims.aud !== GOOGLE_CLIENT_ID || !issuerOk || Number(claims.exp) <= now || claims.email_verified !== 'true') {
    throw new Error('Google identity could not be verified for this application.');
  }

  const email = String(claims.email || '').trim().toLowerCase();
  if (!email) throw new Error('Google account did not provide a verified email address.');
  const rows = readRows_('AuthorizedUsers');
  const entry = rows.find(r => String(r.email || '').trim().toLowerCase() === email && String(r.status || '').trim().toUpperCase() === 'ACTIVE');
  if (!entry) throw new Error('Access denied. Your Google account is not authorized.');
  const role = String(entry.role || 'USER').trim().toUpperCase();
  if (role !== 'ADMIN' && role !== 'USER') throw new Error('Your account has an invalid application role. Contact the administrator.');
  return { email, role };
}

function requireAdmin_(user) {
  if (!user || user.role !== 'ADMIN') throw new Error('Administrator permission is required for this action.');
}

function saveBillingProduct_(input) {
  if (!input || typeof input !== 'object') throw new Error('Product details are required.');
  const productName = String(input.productName || '').trim();
  const category = String(input.category || '').trim();
  const technicalName = String(input.technicalName || '').trim() ||
    (category === 'Fertilizer' ? productName : '');
  const productCompany = String(input.productCompany || '').trim();
  const size = String(input.size || '').trim();
  if (!productName || !productCompany || !size || !category) {
    throw new Error('Product name, product company, pack size and category are required.');
  }
  if (['Fertilizer', 'Pesticide', 'Other'].indexOf(category) < 0) {
    throw new Error('Category must be Fertilizer, Pesticide or Other.');
  }
  if ((category === 'Fertilizer' || category === 'Pesticide') && !technicalName) {
    throw new Error('Technical name is required for fertilizer and pesticide products.');
  }

  const gst = optionalNonNegativeNumber_(input.gst, 'GST') || 0;
  if (gst > 100) throw new Error('GST must be between 0 and 100.');
  let priceInclGst = optionalNonNegativeNumber_(input.priceInclGst, 'Price including GST');
  let priceExclGst = optionalNonNegativeNumber_(input.priceExclGst, 'Price excluding GST');
  if (priceInclGst === '' && priceExclGst === '') {
    throw new Error('Enter a price including GST or excluding GST.');
  }
  if (priceInclGst === '' && priceExclGst !== '') {
    priceInclGst = roundMoney_(priceExclGst * (1 + gst / 100));
  } else if (priceExclGst === '' && priceInclGst !== '') {
    priceExclGst = roundMoney_(priceInclGst / (1 + gst / 100));
  }

  const compoundKey = billingProductKey_(productName, productCompany, size);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName('BillingProducts');
    if (!sheet) throw new Error('Missing BillingProducts sheet. Run setupSheets() first.');
    const headers = getHeaders_(sheet, TABS.BillingProducts);
    const rows = readRows_('BillingProducts');
    const productId = String(input.productId || '').trim();
    const duplicate = rows.find(row =>
      String(row.compoundKey || billingProductKey_(row.productName, row.productCompany, row.size)) === compoundKey &&
      String(row.productId) !== productId &&
      (row.active === '' || isTrue_(row.active))
    );
    if (duplicate) {
      throw new Error('A product with this name, company and size already exists. Edit the existing product instead.');
    }

    const now = new Date().toISOString();
    const existingIndex = productId
      ? rows.findIndex(row => String(row.productId) === productId)
      : -1;
    if (productId && existingIndex < 0) throw new Error('The product being edited no longer exists. Reload the product list.');
    const existing = existingIndex >= 0 ? rows[existingIndex] : null;
    const savedId = productId || Utilities.getUuid();
    const values = {
      ...(existing || {}),
      productId: savedId,
      productName: productName,
      technicalName: technicalName,
      productCompany: productCompany,
      priceInclGst: priceInclGst,
      gst: gst,
      priceExclGst: priceExclGst,
      hsnCode: String(input.hsnCode || '').trim(),
      size: size,
      category: category,
      compoundKey: compoundKey,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      active: true
    };
    if (existingIndex >= 0) {
      const sheetRow = existingIndex + 2;
      sheet.getRange(sheetRow, 1, 1, headers.length).setValues([rowFromValues_(headers, values)]);
    } else {
      appendRows_(sheet, headers, [values]);
    }
    return { productId: savedId };
  } finally {
    lock.releaseLock();
  }
}

function billingProductKey_(productName, productCompany, size) {
  return JSON.stringify([productName, productCompany, size]
    .map(value => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase()));
}

function roundMoney_(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function replaceCompanyPrices_(body) {
  if (!body.company || !Array.isArray(body.records) || !body.records.length) throw new Error('Company and records are required.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const active = ss.getSheetByName('CompanyPrices');
    const history = ss.getSheetByName('PriceHistory');
    const products = ss.getSheetByName('Products');
    const batches = ss.getSheetByName('ImportBatches');
    const details = ss.getSheetByName('ImportDetails');
    const activeHeaders = getHeaders_(active, TABS.CompanyPrices);
    const historyHeaders = getHeaders_(history, TABS.PriceHistory);
    const productHeaders = getHeaders_(products, TABS.Products);
    const batchHeaders = getHeaders_(batches, TABS.ImportBatches);
    const detailHeaders = getHeaders_(details, TABS.ImportDetails);
    const validatedRecords = body.records.map(validateImportRecord_);
    const batchId = Utilities.getUuid();
    const now = new Date();
    const oldValues = active.getDataRange().getValues();
    const headers = oldValues.shift();
    const companyCol = headers.indexOf('companyId');
    const activeCol = headers.indexOf('active');
    const oldRows = oldValues.filter(r => String(r[companyCol]) === String(body.company) && isTrue_(r[activeCol]));

    const productRows = [];
    const productByKey = getProductIndex_(products, productHeaders);
    const newRows = validatedRecords.map(r => {
      const productId = findOrCreateProductId_(r, productByKey, productRows);
      const values = {
        recordId: Utilities.getUuid(),
        companyId: body.company,
        productId: productId,
        tradeName: r.tradeName,
        packSize: r.packSize,
        packUnit: r.packUnit,
        price: r.priceExclGst,
        gst: r.gst,
        mrp: r.mrp,
        effectiveDate: r.effectiveDate || now,
        batchId: batchId,
        active: true,
        priceExclGst: r.priceExclGst,
        priceInclGst: r.priceInclGst,
        comments: r.comments
      };
      return rowFromValues_(activeHeaders, values);
    });

    // Snapshot the previous active list only after the replacement rows are ready.
    if (oldRows.length) {
      const historyRows = oldRows.map(r => historyHeaders.map(header => {
        const index = headers.indexOf(header);
        return index < 0 ? '' : r[index];
      }));
      history.getRange(history.getLastRow() + 1, 1, historyRows.length, historyRows[0].length).setValues(historyRows);
    }
    for (let i = 0; i < oldValues.length; i++) {
      if (String(oldValues[i][companyCol]) === String(body.company) && isTrue_(oldValues[i][activeCol])) {
        active.getRange(i + 2, activeCol + 1).setValue(false);
      }
    }
    if (productRows.length) {
      appendRows_(products, productHeaders, productRows);
    }
    active.getRange(active.getLastRow() + 1, 1, newRows.length, newRows[0].length).setValues(newRows);
    appendRows_(batches, batchHeaders, [{
      batchId: batchId,
      companyId: body.company,
      fileNames: (body.fileNames || []).join(', '),
      importedAt: now,
      approvedAt: now,
      status: 'APPROVED',
      recordCount: newRows.length
    }]);
    appendRows_(details, detailHeaders, validatedRecords.map(r => ({
      detailId: Utilities.getUuid(),
      batchId: batchId,
      sourceFile: r.sourceFile,
      sourceSheet: r.sourceSheet,
      sourceRow: r.sourceRow,
      rawJson: JSON.stringify(r.raw || r),
      status: 'APPROVED'
    })));
    return {
      batchId: batchId,
      approved: newRows.length,
      productsCreated: productRows.length,
      productsLinked: validatedRecords.length
    };
  } finally {
    lock.releaseLock();
  }
}

function migrateLegacyProducts_(sheet) {
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
  const technicalNameCol = headers.indexOf('technicalName');
  const legacyNameCol = headers.indexOf('composition');
  if (technicalNameCol < 0 || legacyNameCol < 0) return;

  if (sheet.getLastRow() > 1) {
    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues();
    rows.forEach((row, index) => {
      const mergedName = mergeProductName_(row[technicalNameCol], row[legacyNameCol]);
      if (mergedName !== String(row[technicalNameCol] || '')) {
        sheet.getRange(index + 2, technicalNameCol + 1).setValue(mergedName);
      }
    });
  }
  sheet.deleteColumn(legacyNameCol + 1);
}

function mergeProductName_(technicalName, legacyNamePart) {
  const name = String(technicalName || '').trim();
  const legacyPart = String(legacyNamePart || '').trim();
  if (!name) return legacyPart;
  if (!legacyPart || name.toLowerCase().includes(legacyPart.toLowerCase())) return name;
  return name + ' ' + legacyPart;
}

function getHeaders_(sheet, expectedHeaders) {
  if (!sheet || !sheet.getLastRow() || !sheet.getLastColumn()) {
    throw new Error('A required sheet or header row is missing. Run setupSheets() first.');
  }
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
  const missing = expectedHeaders.filter(header => headers.indexOf(header) < 0);
  if (missing.length) {
    throw new Error('Missing columns in ' + sheet.getName() + ': ' + missing.join(', ') + '. Run setupSheets() first.');
  }
  return headers;
}

function validateImportRecord_(record) {
  if (!record || typeof record !== 'object') throw new Error('An imported record is invalid.');
  const priceExclGst = optionalNonNegativeNumber_(
    record.priceExclGst === undefined ? record.price : record.priceExclGst,
    'Price excluding GST'
  );
  const priceInclGst = optionalNonNegativeNumber_(record.priceInclGst, 'Price including GST');
  const tradeName = String(record.tradeName || '').trim();
  if (!tradeName || (priceExclGst === '' && priceInclGst === '')) {
    throw new Error('Every approved record must have a product name and at least one valid non-negative price.');
  }
  const technicalName = String(record.technicalName || '').trim();
  if (!technicalName) {
    throw new Error('Every approved record must include a technical name to create its Products entry.');
  }
  return {
    tradeName: tradeName,
    technicalName: technicalName,
    productUnit: String(record.productUnit || '').trim(),
    packSize: optionalNonNegativeNumber_(record.packSize, 'Pack size'),
    packUnit: String(record.packUnit || '').trim(),
    priceExclGst: priceExclGst,
    priceInclGst: priceInclGst,
    gst: optionalNonNegativeNumber_(record.gst, 'GST'),
    mrp: optionalNonNegativeNumber_(record.mrp, 'MRP'),
    comments: String(record.comments || '').trim(),
    effectiveDate: record.effectiveDate || '',
    sourceFile: String(record.sourceFile || ''),
    sourceSheet: String(record.sourceSheet || ''),
    sourceRow: record.sourceRow || '',
    raw: record.raw || record
  };
}

function getProductIndex_(sheet, headers) {
  const values = sheet.getDataRange().getValues();
  const index = {};
  const technicalNameCol = headers.indexOf('technicalName');
  const unitCol = headers.indexOf('unit');
  const idCol = headers.indexOf('productId');
  values.slice(1).forEach(row => {
    const key = productKey_(row[technicalNameCol], row[unitCol]);
    if (key && row[idCol]) index[key] = row[idCol];
  });
  return index;
}

function findOrCreateProductId_(record, productIndex, productRows) {
  const unit = record.productUnit || record.packUnit;
  const key = productKey_(record.technicalName, unit);
  if (!key) return '';
  if (productIndex[key]) return productIndex[key];

  const productId = Utilities.getUuid();
  productIndex[key] = productId;
  productRows.push({
    productId: productId,
    technicalName: record.technicalName,
    unit: unit
  });
  return productId;
}

function productKey_(technicalName, unit) {
  const values = [technicalName, unit].map(value => String(value || '').trim().toLowerCase());
  if (!values[0]) return '';
  return JSON.stringify(values);
}

function rowFromValues_(headers, values) {
  return headers.map(header => Object.prototype.hasOwnProperty.call(values, header) ? values[header] : '');
}

function rowWithOverrides_(headers, row, values) {
  return headers.map((header, index) =>
    Object.prototype.hasOwnProperty.call(values, header) ? values[header] : row[index]
  );
}

function appendRows_(sheet, headers, rows) {
  if (!rows.length) return;
  const values = rows.map(row => rowFromValues_(headers, row));
  sheet.getRange(sheet.getLastRow() + 1, 1, values.length, headers.length).setValues(values);
}

function getProductCatalog_() {
  const products = readRows_('Products');
  const prices = readRows_('CompanyPrices').filter(row => isTrue_(row.active));
  const companies = readRows_('Companies');
  const companiesById = {};
  companies.forEach(company => { companiesById[String(company.companyId)] = company.companyName; });
  const productsById = {};
  products.forEach(product => { productsById[String(product.productId)] = product; });
  const catalog = {};
  prices.forEach(price => {
    const productId = String(price.productId || '');
    const product = productsById[productId] || {};
    const key = productId || String(price.recordId);
    if (!catalog[key]) {
      catalog[key] = {
        productId: productId,
        technicalName: product.technicalName || '',
        unit: product.unit || '',
        tradeNames: [],
        prices: [],
        productEntryMissing: Boolean(productId && !productsById[productId])
      };
    }
    if (price.tradeName && catalog[key].tradeNames.indexOf(price.tradeName) < 0) {
      catalog[key].tradeNames.push(price.tradeName);
    }
    catalog[key].prices.push({
      recordId: price.recordId,
      companyId: price.companyId,
      companyName: companiesById[String(price.companyId)] || String(price.companyId || ''),
      tradeName: price.tradeName || '',
      packSize: price.packSize,
      packUnit: price.packUnit || '',
      price: price.price,
      priceExclGst: price.priceExclGst === '' || price.priceExclGst === undefined ? price.price : price.priceExclGst,
      priceInclGst: price.priceInclGst,
      gst: price.gst,
      mrp: price.mrp,
      comments: price.comments || ''
    });
  });
  const items = Object.keys(catalog).map(key => catalog[key]);
  return {
    items: items,
    missingProductCount: items.filter(item => item.productEntryMissing).length
  };
}

function syncMissingProducts_() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const productSheet = ss.getSheetByName('Products');
    const productHeaders = getHeaders_(productSheet, TABS.Products);
    const priceRows = readRows_('CompanyPrices').filter(row => isTrue_(row.active));
    const importDetails = readRows_('ImportDetails');
    const detailsByBatch = {};
    importDetails.forEach(detail => {
      const batchId = String(detail.batchId || '');
      if (!detailsByBatch[batchId]) detailsByBatch[batchId] = [];
      detailsByBatch[batchId].push(detail);
    });
    Object.keys(detailsByBatch).forEach(batchId => {
      detailsByBatch[batchId].sort((a, b) => Number(a.sourceRow || 0) - Number(b.sourceRow || 0));
    });
    const priceIndexByBatch = {};
    const existing = {};
    readRows_('Products').forEach(product => {
      if (product.productId) existing[String(product.productId)] = product;
    });

    const toAppend = [];
    const toUpdate = [];
    priceRows.forEach(price => {
      const batchId = String(price.batchId || '');
      const priceIndex = priceIndexByBatch[batchId] || 0;
      priceIndexByBatch[batchId] = priceIndex + 1;
      const details = (detailsByBatch[batchId] || [])[priceIndex];
      const productId = String(price.productId || '');
      if (!productId) return;
      const fields = productFieldsFromDetails_(details);

      if (!existing[productId]) {
        const values = {
          productId: productId,
          technicalName: fields.technicalName,
          unit: fields.unit
        };
        toAppend.push(values);
        existing[productId] = values;
      } else {
        const product = existing[productId];
        const updates = {
          technicalName: product.technicalName || fields.technicalName,
          unit: product.unit || fields.unit
        };
        if (updates.technicalName !== (product.technicalName || '') ||
            updates.unit !== (product.unit || '')) {
          const sheetValues = productSheet.getDataRange().getValues();
          const idCol = productHeaders.indexOf('productId');
          const rowIndex = sheetValues.findIndex((row, index) => index > 0 && String(row[idCol]) === productId);
          if (rowIndex > 0) toUpdate.push({ row: rowIndex + 1, values: updates });
          existing[productId] = Object.assign({}, product, updates);
        }
      }
    });
    appendRows_(productSheet, productHeaders, toAppend);
    toUpdate.forEach(update => {
      productHeaders.forEach((header, index) => {
        if (Object.prototype.hasOwnProperty.call(update.values, header)) {
          productSheet.getRange(update.row, index + 1).setValue(update.values[header]);
        }
      });
    });
    return { created: toAppend.length, updated: toUpdate.length };
  } finally {
    lock.releaseLock();
  }
}

function productFieldsFromDetails_(detail) {
  if (!detail || !detail.rawJson) return { technicalName: '', unit: '' };
  const raw = JSON.parse(detail.rawJson);
  const values = {};
  Object.keys(raw).forEach(key => { values[String(key).toLowerCase().replace(/[^a-z0-9]/g, '')] = raw[key]; });
  const read = aliases => {
    const key = aliases.find(alias => values[alias] !== undefined && String(values[alias]).trim() !== '');
    return key ? String(values[key]).trim() : '';
  };
  return {
    technicalName: mergeProductName_(
      read(['technicalname', 'molecule', 'activeingredient', 'genericname']),
      read(['composition', 'formulation', 'formulationtype'])
    ),
    unit: read(['productunit', 'technicalunit', 'formulationunit'])
  };
}

/** Permanently deletes the selected company's active prices and full price/import history. */
function deleteCompanyPriceList_(companyId) {
  if (!companyId) throw new Error('Company ID is required.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const batchSheet = ss.getSheetByName('ImportBatches');
    const batchRows = readRows_('ImportBatches').filter(r => String(r.companyId) === String(companyId));
    const batchIds = new Set(batchRows.map(r => String(r.batchId)));
    const deleted = {};
    deleted.CompanyPrices = deleteRowsMatching_(ss.getSheetByName('CompanyPrices'), 'companyId', companyId);
    deleted.PriceHistory = deleteRowsMatching_(ss.getSheetByName('PriceHistory'), 'companyId', companyId);
    deleted.ImportBatches = deleteRowsMatching_(batchSheet, 'companyId', companyId);
    deleted.ImportDetails = deleteRowsMatchingSet_(ss.getSheetByName('ImportDetails'), 'batchId', batchIds);
    return { companyId, permanentlyDeleted: deleted };
  } finally {
    lock.releaseLock();
  }
}

function deleteRowsMatching_(sheet, columnName, value) {
  return deleteRowsMatchingSet_(sheet, columnName, new Set([String(value)]));
}

function deleteRowsMatchingSet_(sheet, columnName, valuesToDelete) {
  if (!valuesToDelete || valuesToDelete.size === 0 || sheet.getLastRow() < 2) return 0;
  const data = sheet.getDataRange().getValues();
  const headers = data[0];
  const col = headers.indexOf(columnName);
  if (col < 0) throw new Error('Missing column ' + columnName + ' in ' + sheet.getName());
  const rowsToDelete = [];
  for (let i = 1; i < data.length; i++) if (valuesToDelete.has(String(data[i][col]))) rowsToDelete.push(i + 1);
  rowsToDelete.reverse().forEach(rowNo => sheet.deleteRow(rowNo));
  return rowsToDelete.length;
}

function readRows_(tabName) {
  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(tabName);
  if (!sheet) throw new Error('Missing sheet: ' + tabName + '. Run setupSheets() first.');
  const values = sheet.getDataRange().getValues();
  if (!values.length) return [];
  const headers = values.shift();
  return values.filter(row => row.some(cell => cell !== '')).map(row => Object.fromEntries(headers.map((h, i) => [h, row[i]])));
}

function isTrue_(value) { return value === true || String(value).toUpperCase() === 'TRUE'; }
function optionalNonNegativeNumber_(value, fieldName) {
  if (value === '' || value === null || value === undefined) return '';
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new Error(fieldName + ' must be a non-negative number.');
  return number;
}
function json_(value) { return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON); }
