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
  AuthorizedUsers: ['email', 'role', 'status', 'createdAt'],
  Companies: ['companyId', 'companyName', 'active'],
  Products: ['productId', 'technicalName', 'composition', 'unit'],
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
  return json_({ ok: true, data: { service: 'Fertilizer Price Desk API', version: '0.2.0', authRequired: true } });
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const user = authenticateRequest_(body.idToken);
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
      case 'replaceCompanyPrices':
        requireAdmin_(user);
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
  migrateLegacyPrices_(ss.getSheetByName('CompanyPrices'));
  migrateLegacyPrices_(ss.getSheetByName('PriceHistory'));
  Logger.log('Initialized spreadsheet: ' + ss.getUrl());
  Logger.log('Tabs: ' + ss.getSheets().map(s => s.getName()).join(', '));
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
  const composition = String(record.composition || '').trim();
  if (!technicalName && !composition) {
    throw new Error('Every approved record must include a technical name or composition to create its Products entry.');
  }
  return {
    tradeName: tradeName,
    technicalName: technicalName,
    composition: composition,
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
  const compositionCol = headers.indexOf('composition');
  const unitCol = headers.indexOf('unit');
  const idCol = headers.indexOf('productId');
  values.slice(1).forEach(row => {
    const key = productKey_(row[technicalNameCol], row[compositionCol], row[unitCol]);
    if (key && row[idCol]) index[key] = row[idCol];
  });
  return index;
}

function findOrCreateProductId_(record, productIndex, productRows) {
  const unit = record.productUnit || record.packUnit;
  const key = productKey_(record.technicalName, record.composition, unit);
  if (!key) return '';
  if (productIndex[key]) return productIndex[key];

  const productId = Utilities.getUuid();
  productIndex[key] = productId;
  productRows.push({
    productId: productId,
    technicalName: record.technicalName,
    composition: record.composition,
    unit: unit
  });
  return productId;
}

function productKey_(technicalName, composition, unit) {
  const values = [technicalName, composition, unit].map(value => String(value || '').trim().toLowerCase());
  if (!values[0] && !values[1]) return '';
  return JSON.stringify(values);
}

function rowFromValues_(headers, values) {
  return headers.map(header => Object.prototype.hasOwnProperty.call(values, header) ? values[header] : '');
}

function appendRows_(sheet, headers, rows) {
  if (!rows.length) return;
  const values = rows.map(row => rowFromValues_(headers, row));
  sheet.getRange(sheet.getLastRow() + 1, 1, values.length, headers.length).setValues(values);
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
