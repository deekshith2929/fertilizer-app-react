import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Upload, Sprout, LayoutDashboard, Building2, Package, GitCompareArrows,
  FileClock, Settings, Search, CheckCircle2, AlertTriangle, FileSpreadsheet,
  FileText, RefreshCw, Receipt, ClipboardList, Menu, X, ChevronRight, ShieldCheck, Download
} from 'lucide-react';
import Fuse from 'fuse.js';
import { downloadImportTemplate, parseFiles } from '../lib/importer.js';
import { loadProductCatalog } from '../lib/catalog.js';
import { analyzeIntelligentPriceSearch } from '../lib/price-comparison.js';
import { apiRequest, isGuestMode, isImportApprovalDirectUrlHidden } from '../lib/api.js';
import BillingPage from './Billing.jsx';
import StockReportPage from './StockReport.jsx';

const priceNav = [
  ['Overview', LayoutDashboard], ['Companies', Building2], ['Product catalogue', Package],
  ['Import & approval', Upload], ['Price comparison', GitCompareArrows], ['Price history', FileClock]
];
export default function App() {
  const guestMode = isGuestMode();
  const hideImportApproval = guestMode && isImportApprovalDirectUrlHidden();
  const [module, setModule] = useState('Price List');
  const [active, setActive] = useState(() => hideImportApproval ? 'Overview' : 'Import & approval');
  const [menuOpen, setMenuOpen] = useState(false);
  const [company, setCompany] = useState('');
  const [companies, setCompanies] = useState([]);
  const [companiesLoading, setCompaniesLoading] = useState(true);
  const [companiesError, setCompaniesError] = useState('');
  const [activePrices, setActivePrices] = useState([]);
  const [historyRows, setHistoryRows] = useState([]);
  const [pageDataLoading, setPageDataLoading] = useState(false);
  const [pageDataError, setPageDataError] = useState('');
  const [companyActionNotice, setCompanyActionNotice] = useState('');
  const [deletingCompanyId, setDeletingCompanyId] = useState('');
  const [catalogItems, setCatalogItems] = useState([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [catalogNotice, setCatalogNotice] = useState('');
  const [missingProductCount, setMissingProductCount] = useState(0);
  const [files, setFiles] = useState([]);
  const [records, setRecords] = useState([]);
  const [selectedRecordIds, setSelectedRecordIds] = useState([]);
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [packFilter, setPackFilter] = useState('');
  const [intelligentStrictSearch, setIntelligentStrictSearch] = useState(false);
  const [confirmedSpellingMatches, setConfirmedSpellingMatches] = useState([]);
  const [reviewFilter, setReviewFilter] = useState('all');
  const [notice, setNotice] = useState('');
  const activeCompanies = companies.filter(c => c.active === true || String(c.active).toUpperCase() === 'TRUE');
  const isValidPrice = value => value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0;
  const isProductComplete = record => Boolean(record.technicalName?.trim());
  const isRecordReady = record => Boolean(record.tradeName && isProductComplete(record) && (isValidPrice(record.priceExclGst) || isValidPrice(record.priceInclGst)));
  const validCount = records.filter(isRecordReady).length;
  const fuse = useMemo(() => new Fuse(records, { keys: ['tradeName', 'technicalName'], threshold: 0.35 }), [records]);
  const searchedRecords = query ? fuse.search(query).map(x => x.item) : records;
  const shown = searchedRecords.filter(record =>
    reviewFilter === 'ready' ? isRecordReady(record) :
      reviewFilter === 'attention' ? !isRecordReady(record) : true
  );
  const catalogFuse = useMemo(() => new Fuse(catalogItems, {
    keys: ['technicalName', 'unit', 'tradeNames', 'prices.tradeName', 'prices.companyName'],
    threshold: 0.35
  }), [catalogItems]);
  const intelligentSearchResult = useMemo(() => (
    active === 'Price comparison' && intelligentStrictSearch && query
      ? analyzeIntelligentPriceSearch(catalogItems, query, {
        confirmedProductIds: confirmedSpellingMatches
          .filter(match => match.query === query)
          .map(match => match.productId)
      })
      : null
  ), [active, catalogItems, confirmedSpellingMatches, intelligentStrictSearch, query]);
  const shownCatalog = intelligentSearchResult
    ? intelligentSearchResult.matches.map(result => result.product)
    : query ? catalogFuse.search(query).map(result => result.item) : catalogItems;
  const possibleProductMatches = intelligentSearchResult
    ? intelligentSearchResult.suggestions
      .filter(result => result.product.productId && (!packFilter || result.product.prices.some(price => packKey(price) === packFilter)))
      .map(result => ({ ...result.product, similarity: result.score }))
    : [];
  const searchedComparisonRows = shownCatalog.flatMap(product => product.prices.map(price => ({ ...product, ...price })));
  const packOptions = Array.from(new Map(searchedComparisonRows.map(row => {
    const key = packKey(row);
    return [key, { key, label: formatPack(row) }];
  })).values()).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  const comparisonRows = searchedComparisonRows.filter(row => !packFilter || packKey(row) === packFilter);

  useEffect(() => {
    let cancelled = false;
    apiRequest('listCompanies').then(result => {
      if (!Array.isArray(result)) throw new Error('The company list returned an invalid response.');
      const listedCompanies = result.filter(c => c.companyId && c.companyName)
        .sort((a, b) => String(a.companyName).localeCompare(String(b.companyName)));
      if (!cancelled) setCompanies(listedCompanies);
    }).catch(error => {
      if (!cancelled) setCompaniesError(error.message || 'Could not load the company list.');
    }).finally(() => {
      if (!cancelled) setCompaniesLoading(false);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (module !== 'Price List' || !['Overview', 'Companies', 'Price history'].includes(active)) return undefined;
    let cancelled = false;
    setPageDataLoading(true);
    setPageDataError('');
    const action = active === 'Price history' ? 'listPriceHistory' : 'listCompanyPrices';
    apiRequest(action).then(result => {
      if (!Array.isArray(result)) throw new Error(`The ${active.toLowerCase()} data returned an invalid response.`);
      if (cancelled) return;
      if (active === 'Price history') setHistoryRows(result);
      else setActivePrices(result);
    }).catch(error => {
      if (!cancelled) setPageDataError(error.message || `Could not load ${active.toLowerCase()} data.`);
    }).finally(() => {
      if (!cancelled) setPageDataLoading(false);
    });
    return () => { cancelled = true; };
  }, [module, active]);

  useEffect(() => {
    if (module !== 'Price List' || !['Product catalogue', 'Price comparison'].includes(active)) return undefined;
    let cancelled = false;
    setCatalogLoading(true);
    setCatalogError('');
    loadProductCatalog(apiRequest).then(result => {
      if (!cancelled) {
        setCatalogItems(result.items);
        setMissingProductCount(Number(result.missingProductCount) || 0);
        if (result.legacyMode) {
          setCatalogNotice('Using the current live API’s price-list actions. Search matches trade names and companies; deploy the latest Apps Script to search Products technical names.');
        } else {
          setCatalogNotice('');
        }
      }
    }).catch(error => {
      if (!cancelled) setCatalogError(error.message || 'Could not load products and prices.');
    }).finally(() => {
      if (!cancelled) setCatalogLoading(false);
    });
    return () => { cancelled = true; };
  }, [module, active]);

  useEffect(() => {
    if (packFilter && !packOptions.some(option => option.key === packFilter)) {
      setPackFilter('');
    }
  }, [packFilter, packOptions]);

  async function syncMissingProducts() {
    setCatalogLoading(true);
    setCatalogError('');
    setCatalogNotice('');
    try {
      const result = await apiRequest('syncMissingProducts');
      if (!Number.isInteger(result?.created) || !Number.isInteger(result?.updated)) {
        throw new Error('The deployed Apps Script did not confirm Product sync. Deploy the latest apps-script/Code.gs version.');
      }

      setCatalogNotice(`Product sheet sync complete: ${result.created} created, ${result.updated} updated.`);
      const catalog = await loadProductCatalog(apiRequest);
      setCatalogItems(catalog.items);
      setMissingProductCount(Number(catalog.missingProductCount) || 0);
      if (catalog.legacyMode) setCatalogNotice('Using the current live API’s price-list actions. Deploy the latest Apps Script for technical-name search.');
    } catch (error) {
      setCatalogError(error.message || 'Could not sync missing Product records.');
    } finally {
      setCatalogLoading(false);
    }
  }

  function confirmPossibleProductMatch(product) {
    setConfirmedSpellingMatches(current => [
      ...current.filter(match => match.query !== query || match.productId !== product.productId),
      { query, productId: product.productId }
    ]);
    setCatalogNotice(`Included ${product.technicalName} for this search only. This confirmation is not saved.`);
  }

  async function deleteCompanyPriceList(targetCompany) {
    const companyName = targetCompany.companyName || targetCompany.companyId;
    const count = activePrices.filter(row => String(row.companyId) === String(targetCompany.companyId)).length;
    const confirmed = window.confirm(
      `Permanently delete ${companyName}'s price list and all its price history and import records? This cannot be undone.`
    );
    if (!confirmed) return;
    setDeletingCompanyId(String(targetCompany.companyId));
    setCompanyActionNotice('');
    setPageDataError('');
    try {
      const result = await apiRequest('deleteCompanyPriceList', { companyId: targetCompany.companyId });
      if (!result || String(result.companyId) !== String(targetCompany.companyId)) {
        throw new Error('The server did not confirm deletion of this company price list.');
      }
      setActivePrices(current => current.filter(row => String(row.companyId) !== String(targetCompany.companyId)));
      setHistoryRows(current => current.filter(row => String(row.companyId) !== String(targetCompany.companyId)));
      setCompanyActionNotice(`Deleted ${companyName}'s price list and associated history/import records.`);
    } catch (error) {
      setPageDataError(error.message || 'Could not delete the company price list.');
    } finally {
      setDeletingCompanyId('');
    }
  }

  async function importFiles() {
    if (!company) return setNotice('Select a company before importing.');
    if (!files.length) return setNotice('Choose at least one Excel or PDF file.');
    setBusy(true); setNotice('');
    try {
      const result = await parseFiles(files);
      setRecords(result.records.map(r => ({ ...r, company })));
      setReviewFilter('all');
      setSelectedRecordIds([]);
      setErrors(result.errors);
      setNotice(`Extracted ${result.records.length} records from ${files.length} file(s). Review the rows before approval.`);
    } catch (e) { setNotice(e.message || 'Could not read the selected files.'); }
    finally { setBusy(false); }
  }
  async function approve() {
    if (!validCount) return setNotice('No complete rows are ready. Add a product name and at least one valid price before approval.');
    setBusy(true);
    try {
      const result = await apiRequest('replaceCompanyPrices', {
        company,
        records: records.filter(r => r.tradeName && isProductComplete(r) && (isValidPrice(r.priceExclGst) || isValidPrice(r.priceInclGst)))
          .map(r => ({ ...r, price: r.priceExclGst })),
        fileNames: files.map(f => f.name)
      });
      const companyName = companies.find(c => String(c.companyId) === String(company))?.companyName || company;
      if (!Number.isInteger(result?.productsCreated) || !Number.isInteger(result?.productsLinked)) {
        setNotice(`Prices were approved for ${companyName}, but the deployed Apps Script did not confirm Product sync. Deploy the latest apps-script/Code.gs as a new version, then check Products before re-importing; do not approve this batch again yet.`);
      } else {
        setNotice(`Approved ${validCount} records for ${companyName}; ${result.productsCreated} new product records created and ${result.productsLinked} linked. Previous prices should be retained in history.`);
      }
      setRecords([]); setSelectedRecordIds([]); setFiles([]);
    } catch (e) { setNotice(e.message); }
    finally { setBusy(false); }
  }
  function updateRecord(id, field, value) { setRecords(prev => prev.map(r => r._id === id ? { ...r, [field]: value } : r)); }
  function toggleRecordSelection(id) {
    setSelectedRecordIds(prev => prev.includes(id) ? prev.filter(selectedId => selectedId !== id) : [...prev, id]);
  }
  function toggleVisibleSelection() {
    const visibleIds = shown.map(r => r._id);
    const allVisibleSelected = visibleIds.length > 0 && visibleIds.every(id => selectedRecordIds.includes(id));
    setSelectedRecordIds(prev => allVisibleSelected
      ? prev.filter(id => !visibleIds.includes(id))
      : [...new Set([...prev, ...visibleIds])]);
  }
  function discardSelectedRecords() {
    const discardedIds = new Set(selectedRecordIds);
    const discardedCount = records.filter(r => discardedIds.has(r._id)).length;
    setRecords(prev => prev.filter(r => !discardedIds.has(r._id)));
    setSelectedRecordIds([]);
    setNotice(`Discarded ${discardedCount} selected record${discardedCount === 1 ? '' : 's'} from this import batch.`);
  }
  function chooseModule(next) {
    setModule(next); setMenuOpen(false);
    if (next === 'Price List') setActive(hideImportApproval ? 'Overview' : 'Import & approval');
  }

  return <div className="appShell">
    <aside className="desktopSidebar">
      <Brand />
      <div className="navLabel">WORKSPACE</div>
      <button className={`moduleNav ${module === 'Price List' ? 'active' : ''}`} onClick={() => chooseModule('Price List')}><GitCompareArrows size={18}/><span>Price List</span></button>
      <button className={`moduleNav ${module === 'Billing' ? 'active' : ''}`} onClick={() => chooseModule('Billing')}><Receipt size={18}/><span>Billing</span></button>
      <button className={`moduleNav ${module === 'Stock Report' ? 'active' : ''}`} onClick={() => chooseModule('Stock Report')}><ClipboardList size={18}/><span>Stock Report</span></button>
      {module === 'Price List' && <div className="subNav">{priceNav.filter(([label]) => !hideImportApproval || label !== 'Import & approval').map(([label, Icon]) => <button key={label} className={`navItem ${active === label ? 'selected' : ''}`} onClick={() => setActive(label)}><Icon size={17}/>{label}</button>)}</div>}
      <div className="sidebarBottom"><Settings size={16}/> Settings <span className="version">v0.2 starter</span></div>
    </aside>

    <main className="mainArea">
      <header className="topbar">
        <button className="mobileMenuButton" aria-label="Open navigation" onClick={() => setMenuOpen(v => !v)}>{menuOpen ? <X/> : <Menu/>}</button>
        <div className="topTitle"><span className="eyebrow">FERTILIZER MANAGEMENT</span><h1>{module === 'Price List' ? active : module}</h1></div>
        <div className="profile"><span className="online"/> <span>Personal workspace</span></div>
      </header>

      {menuOpen && <div className="mobileDrawer">
        <div className="drawerTitle">Modules</div>
        <button className={module === 'Price List' ? 'drawerActive' : ''} onClick={() => chooseModule('Price List')}><GitCompareArrows/> Price List</button>
        <button className={module === 'Billing' ? 'drawerActive' : ''} onClick={() => chooseModule('Billing')}><Receipt/> Billing</button>
        <button className={module === 'Stock Report' ? 'drawerActive' : ''} onClick={() => chooseModule('Stock Report')}><ClipboardList/> Stock Report</button>
        {module === 'Price List' && <><div className="drawerTitle">Price List pages</div>{priceNav.filter(([label]) => !hideImportApproval || label !== 'Import & approval').map(([label, Icon]) => <button key={label} className={active === label ? 'drawerActive' : ''} onClick={() => {setActive(label);setMenuOpen(false);}}><Icon/> {label}</button>)}</>}
      </div>}

      {module === 'Price List' && <div className="mobileSubNav">{priceNav.filter(([label]) => !hideImportApproval || label !== 'Import & approval').map(([label]) => <button key={label} className={active === label ? 'chosen' : ''} onClick={() => setActive(label)}>{label}</button>)}</div>}

      <section className="pageContent">
        {module === 'Price List' && active === 'Import & approval' && !hideImportApproval ? <>
          <div className="intro"><div><div className="sectionKicker">PRICE LIST MANAGEMENT</div><h2>Update a company's price list</h2><p>Upload a new company price list, review the extracted records and approve the batch.</p></div><div className="monthTag">Monthly update</div></div>
          {guestMode && <p className="notice" role="status">Guest import and price-list approval are enabled by the spreadsheet configuration.</p>}
          <div className="stepper"><div className="step current"><i>1</i><span>Upload files</span></div><div className="stepLine"/><div className={`step ${records.length ? 'current' : ''}`}><i>2</i><span>Review records</span></div><div className="stepLine"/><div className="step"><i>3</i><span>Approve & replace</span></div></div>
          <div className="panel uploadPanel"><div className="panelHead"><div><h3>1. Company and files</h3><p>One company per import batch. Upload multiple files together.</p></div><span className="secure"><ShieldCheck size={15}/> Existing list protected</span></div>
            <label className="fieldLabel" htmlFor="companySelect">COMPANY</label><select id="companySelect" className="select" value={company} disabled={companiesLoading || !!companiesError || !activeCompanies.length || records.length > 0} onChange={e => setCompany(e.target.value)}><option value="">{companiesLoading ? 'Loading companies…' : companiesError ? 'Company list unavailable' : activeCompanies.length ? 'Select a company' : 'No active companies listed'}</option>{activeCompanies.map(c => <option key={c.companyId} value={c.companyId}>{c.companyName}</option>)}</select>
            {companiesError ? <p className="error">{companiesError}</p> : !companiesLoading && !activeCompanies.length ? <p className="panelHint">Add active companies to the spreadsheet’s Companies tab to enable imports.</p> : null}
            <div className="templateRow"><span>Excel columns include Product, Technical Name, Product Unit, Pack Size, Pack Unit, both prices, GST %, MRP and Comments. Product, Technical Name, and at least one price are required for approval.</span><button className="secondary" type="button" onClick={downloadImportTemplate}><Download size={15}/> Download Excel template</button></div>
            <label className="dropzone"><input type="file" accept=".xlsx,.xls,.pdf" multiple onChange={e => setFiles(Array.from(e.target.files || []))}/><div className="uploadIcon"><Upload size={22}/></div><b>Choose Excel or PDF files</b><span>Browse files on your device · Multiple files supported</span><div className="fileTypes"><span><FileSpreadsheet size={14}/> XLSX / XLS</span><span><FileText size={14}/> PDF</span></div></label>
            {files.length > 0 && <div className="fileList">{files.map((f, i) => <div className="fileRow" key={`${f.name}-${i}`}><FileText size={16}/><span>{f.name}</span><small>{(f.size / 1024).toFixed(0)} KB</small></div>)}</div>}
            <div className="actions"><button className="primary" disabled={busy} onClick={importFiles}>{busy ? <RefreshCw className="spin" size={16}/> : <Upload size={16}/>} Extract and preview</button></div>
          </div>
          {(records.length > 0 || errors.length > 0) && <div className="panel reviewPanel"><div className="panelHead"><div><h3>2. Review extracted records</h3><p>Check extracted values before approving the company batch.</p></div><div className="countPill">{records.length} records</div></div>
            <div className="stats" aria-label="Filter imported records">
              <button type="button" className={`statCard ${reviewFilter === 'all' ? 'selected' : ''}`} aria-pressed={reviewFilter === 'all'} onClick={() => setReviewFilter('all')}><small>Extracted</small><b>{records.length}</b></button>
              <button type="button" className={`statCard ${reviewFilter === 'ready' ? 'selected' : ''}`} aria-pressed={reviewFilter === 'ready'} onClick={() => setReviewFilter('ready')}><small>Ready to approve</small><b>{validCount}</b></button>
              <button type="button" className={`statCard ${reviewFilter === 'attention' ? 'selected' : ''}`} aria-pressed={reviewFilter === 'attention'} onClick={() => setReviewFilter('attention')}><small>Needs attention</small><b>{records.length - validCount}</b></button>
            </div>
            {errors.map(e => <p className="error" key={e}><AlertTriangle size={15}/>{e}</p>)}
            <div className="tableTools"><label className="search"><Search size={16}/><input aria-label="Filter imported products" placeholder="Filter imported products..." value={query} onChange={e => setQuery(e.target.value)}/></label><div className="tableActions">{selectedRecordIds.length > 0 && <button className="textButton discardButton" onClick={discardSelectedRecords}>Discard selected ({selectedRecordIds.length})</button>}<button className="textButton" onClick={() => {setRecords([]);setSelectedRecordIds([]);setQuery('');setReviewFilter('all');}}>Clear preview</button></div></div>
            <div className="tableWrap"><table><thead><tr><th className="selectionCell"><input className="rowCheckbox" type="checkbox" aria-label="Select all visible products" checked={shown.length > 0 && shown.every(r => selectedRecordIds.includes(r._id))} onChange={toggleVisibleSelection}/></th><th>PRODUCT / TRADE NAME</th><th>TECHNICAL NAME</th><th>PRODUCT UNIT</th><th>PACK SIZE</th><th>PACK UNIT</th><th>PRICE EXCL GST</th><th>PRICE INCL GST</th><th>GST %</th><th>MRP</th><th>COMMENTS</th><th>STATUS</th></tr></thead><tbody>{shown.map(r => { const ready = r.tradeName && isProductComplete(r) && (isValidPrice(r.priceExclGst) || isValidPrice(r.priceInclGst)); return <tr key={r._id}><td className="selectionCell"><input className="rowCheckbox" type="checkbox" aria-label={`Select ${r.tradeName || 'unnamed product'}`} checked={selectedRecordIds.includes(r._id)} onChange={() => toggleRecordSelection(r._id)}/></td><td><input value={r.tradeName} onChange={e => updateRecord(r._id, 'tradeName', e.target.value)} placeholder={r.pdfText ? 'PDF needs mapping' : 'Product name'}/><small className="source">{r.sourceFile} · {r.sourceSheet}</small>{r.pdfText && <details><summary>View extracted PDF text</summary><pre>{r.pdfText}</pre></details>}</td><td><input value={r.technicalName} onChange={e => updateRecord(r._id, 'technicalName', e.target.value)} placeholder="Technical name"/></td><td><input value={r.productUnit} onChange={e => updateRecord(r._id, 'productUnit', e.target.value)} placeholder="e.g. KG"/></td><td><input type="number" min="0" step="any" value={r.packSize} onChange={e => updateRecord(r._id, 'packSize', e.target.value)} placeholder="e.g. 500"/></td><td><select value={r.packUnit || ''} onChange={e => updateRecord(r._id, 'packUnit', e.target.value)}><option value="">Select unit</option>{r.packUnit && !['ML', 'LTR', 'GM', 'KG'].includes(r.packUnit) && <option value={r.packUnit}>Imported: {r.packUnit}</option>}<option value="ML">ML</option><option value="LTR">LTR</option><option value="GM">GM</option><option value="KG">KG</option></select></td><td><input type="number" min="0" step="any" value={r.priceExclGst} onChange={e => updateRecord(r._id, 'priceExclGst', e.target.value)} placeholder="0.00"/></td><td><input type="number" min="0" step="any" value={r.priceInclGst} onChange={e => updateRecord(r._id, 'priceInclGst', e.target.value)} placeholder="0.00"/></td><td><input type="number" min="0" step="any" value={r.gst} onChange={e => updateRecord(r._id, 'gst', e.target.value)} placeholder="%"/></td><td><input type="number" min="0" step="any" value={r.mrp} onChange={e => updateRecord(r._id, 'mrp', e.target.value)} placeholder="0.00"/></td><td><input value={r.comments} onChange={e => updateRecord(r._id, 'comments', e.target.value)} placeholder="Optional notes"/></td><td><span className={`status ${ready ? 'ready' : 'review'}`}>{ready ? 'Ready' : 'Review'}</span></td></tr>;})}</tbody></table></div>
            <div className="approvalBar"><div><b>{validCount} of {records.length} records ready</b><small>Each approved record needs a technical name to create/link its Products entry. Previous prices are retained permanently.</small></div><button className="primary" disabled={busy || !validCount} onClick={approve}><CheckCircle2 size={16}/> Approve & replace</button></div>
          </div>}
          {notice && <div className="notice" role="status">{notice}</div>}
        </> : module === 'Price List' && active === 'Product catalogue' ? <ProductCatalogue
          items={shownCatalog}
          query={query}
          onQueryChange={setQuery}
          loading={catalogLoading}
          error={catalogError}
          notice={catalogNotice}
          onSync={syncMissingProducts}
          missingProductCount={missingProductCount}
          readOnly={guestMode}
        /> : module === 'Price List' && active === 'Price comparison' ? <PriceComparison
          rows={comparisonRows}
          query={query}
          onQueryChange={setQuery}
          strictSearch={intelligentStrictSearch}
          onStrictSearchChange={setIntelligentStrictSearch}
          possibleMatches={possibleProductMatches}
          onConfirmMatch={confirmPossibleProductMatch}
          packOptions={packOptions}
          packFilter={packFilter}
          onPackFilterChange={setPackFilter}
          loading={catalogLoading}
          error={catalogError}
          notice={catalogNotice}
        /> : module === 'Price List' && active === 'Overview' ? <OverviewPage
          companies={companies}
          prices={activePrices}
          loading={companiesLoading || pageDataLoading}
          error={companiesError || pageDataError}
          onNavigate={setActive}
        /> : module === 'Price List' && active === 'Companies' ? <CompaniesPage
          companies={companies}
          prices={activePrices}
          loading={companiesLoading || pageDataLoading}
          error={companiesError || pageDataError}
          notice={companyActionNotice}
          deletingCompanyId={deletingCompanyId}
          onDeletePriceList={deleteCompanyPriceList}
          readOnly={guestMode}
        /> : module === 'Price List' && active === 'Price history' ? <PriceHistoryPage
          rows={historyRows}
          companies={companies}
          loading={companiesLoading || pageDataLoading}
          error={companiesError || pageDataError}
        /> : module === 'Billing' ? <BillingPage /> : module === 'Stock Report' ? <StockReportPage /> : module === 'Price List' ? <Placeholder title={active} description={placeholderDescription(active)} onBack={() => setActive(hideImportApproval ? 'Overview' : 'Import & approval')} /> : <Placeholder title={module} description="This workspace will be available here." onBack={() => chooseModule('Price List')} />}
      </section>

      <nav className="mobileBottomNav" aria-label="Main modules">
        <button className={module === 'Price List' ? 'active' : ''} onClick={() => chooseModule('Price List')}><GitCompareArrows/><span>Price List</span></button>
        <button className={module === 'Billing' ? 'active' : ''} onClick={() => chooseModule('Billing')}><Receipt/><span>Billing</span></button>
        <button className={module === 'Stock Report' ? 'active' : ''} onClick={() => chooseModule('Stock Report')}><ClipboardList/><span>Stock Report</span></button>
      </nav>
    </main>
  </div>;
}

function Brand() { return <div className="brand"><div className="brandIcon"><Sprout size={22}/></div><div><b>Fertilizer Desk</b><small>Price intelligence</small></div></div>; }
function packKey(row) {
  const size = String(row.packSize ?? '').trim();
  const numericSize = size === '' ? '' : Number(size);
  const normalizedSize = size !== '' && Number.isFinite(numericSize) ? String(numericSize) : size.toLowerCase();
  return JSON.stringify([normalizedSize, String(row.packUnit ?? '').trim().toUpperCase()]);
}
function formatPack(row) {
  return [row.packSize, row.packUnit]
    .filter(value => value !== '' && value !== undefined && value !== null)
    .join(' ') || 'Pack not specified';
}
function formatDate(value) {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString();
}
function isActiveCompany(company) {
  return company.active === true || String(company.active).toUpperCase() === 'TRUE';
}
function OverviewPage({ companies, prices, loading, error, onNavigate }) {
  const activeCompanies = companies.filter(isActiveCompany);
  const productCount = new Set(prices.map(row => String(row.productId || row.tradeName || '')).filter(Boolean)).size;
  const recentPrices = [...prices].sort((a, b) => new Date(b.effectiveDate || 0) - new Date(a.effectiveDate || 0)).slice(0, 8);
  const companyNames = new Map(companies.map(item => [String(item.companyId), item.companyName]));
  const latestDate = recentPrices.length ? formatDate(recentPrices[0].effectiveDate) : '—';
  return <div className="catalogPage">
    <div className="intro"><div><div className="sectionKicker">PRICE LIST SUMMARY</div><h2>Overview</h2><p>Current coverage and the latest approved prices across your active company lists.</p></div></div>
    {error && <p className="error" role="alert">{error}</p>}
    {loading && <p className="catalogState">Loading price list overview…</p>}
    {!loading && !error && <>
      <div className="overviewStats">
        <button type="button" className="overviewStat" onClick={() => onNavigate('Companies')}><small>Active companies</small><b>{activeCompanies.length}</b><span>View company lists</span></button>
        <button type="button" className="overviewStat" onClick={() => onNavigate('Price comparison')}><small>Active price records</small><b>{prices.length}</b><span>Compare prices</span></button>
        <button type="button" className="overviewStat" onClick={() => onNavigate('Product catalogue')}><small>Products priced</small><b>{productCount}</b><span>View product catalogue</span></button>
        <div className="overviewStat"><small>Latest price effective</small><b className="overviewDate">{latestDate}</b><span>Based on active price rows</span></div>
      </div>
      <div className="panel overviewPanel"><div className="panelHead"><div><h3>Latest active prices</h3><p>Most recently effective rows across active company price lists.</p></div><button type="button" className="textButton" onClick={() => onNavigate('Price comparison')}>Price comparison →</button></div>
        {!recentPrices.length ? <p className="catalogState">No active prices are available yet. Import and approve a company price list to get started.</p> :
          <div className="tableWrap"><table className="dataTable overviewTable"><thead><tr><th>PRODUCT</th><th>COMPANY</th><th>PACK</th><th>PRICE INCL GST</th><th>EFFECTIVE DATE</th></tr></thead><tbody>{recentPrices.map((row, index) => <tr key={row.recordId || index}><td>{row.tradeName || '—'}</td><td>{companyNames.get(String(row.companyId)) || row.companyId || '—'}</td><td>{formatPack(row)}</td><td>{row.priceInclGst ?? '—'}</td><td>{formatDate(row.effectiveDate)}</td></tr>)}</tbody></table></div>}
      </div>
    </>}
  </div>;
}
function CompaniesPage({ companies, prices, loading, error, notice, deletingCompanyId, onDeletePriceList, readOnly }) {
  const [query, setQuery] = useState('');
  const counts = new Map();
  prices.forEach(row => {
    const id = String(row.companyId || '');
    counts.set(id, (counts.get(id) || 0) + 1);
  });
  const filteredCompanies = companies.filter(item =>
    `${item.companyName || ''} ${item.companyId || ''}`.toLowerCase().includes(query.trim().toLowerCase())
  );
  return <div className="catalogPage">
    <div className="intro"><div><div className="sectionKicker">COMPANY DIRECTORY</div><h2>Companies</h2><p>Review listed companies and the size of each active price list.</p></div></div>
    <div className="catalogToolbar"><label className="search"><Search size={16}/><input aria-label="Search companies" placeholder="Search companies..." value={query} onChange={event => setQuery(event.target.value)}/></label><span className="countPill">{companies.length} companies · {companies.filter(isActiveCompany).length} active</span></div>
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    {loading && <p className="catalogState">Loading companies and active price lists…</p>}
    {!loading && !error && !filteredCompanies.length && <p className="catalogState">{companies.length ? 'No companies match this search.' : 'No companies are listed in the Companies sheet.'}</p>}
    {!loading && filteredCompanies.length > 0 && <div className="tableWrap catalogTableWrap"><table className="dataTable companiesTable"><thead><tr><th>COMPANY</th><th>COMPANY ID</th><th>STATUS</th><th>ACTIVE PRICE RECORDS</th>{!readOnly && <th>PRICE LIST</th>}</tr></thead><tbody>{filteredCompanies.map(item => {
      const count = counts.get(String(item.companyId)) || 0;
      const active = isActiveCompany(item);
      return <tr key={item.companyId}><td>{item.companyName}</td><td>{item.companyId}</td><td><span className={`status ${active ? 'ready' : 'review'}`}>{active ? 'Active' : 'Inactive'}</span></td><td>{count}</td>{!readOnly && <td>{count > 0 && <button type="button" className="textButton discardButton" disabled={Boolean(deletingCompanyId)} onClick={() => onDeletePriceList(item)}>{deletingCompanyId === String(item.companyId) ? 'Deleting…' : 'Delete price list'}</button>}</td>}</tr>;
    })}</tbody></table></div>}
    {!loading && !error && <p className="companyDeleteNote">Deleting a price list permanently removes that company’s active prices, price history, and import records. The company itself remains listed.</p>}
  </div>;
}
function PriceHistoryPage({ rows, companies, loading, error }) {
  const [query, setQuery] = useState('');
  const [companyFilter, setCompanyFilter] = useState('');
  const companyNames = new Map(companies.map(item => [String(item.companyId), item.companyName]));
  const filteredRows = rows.filter(row => {
    if (companyFilter && String(row.companyId) !== companyFilter) return false;
    const searchable = [
      row.tradeName, row.productId, row.companyId, companyNames.get(String(row.companyId)),
      row.packSize, row.packUnit, row.comments, row.batchId
    ].join(' ').toLowerCase();
    return searchable.includes(query.trim().toLowerCase());
  }).sort((a, b) => new Date(b.effectiveDate || 0) - new Date(a.effectiveDate || 0));
  return <div className="catalogPage">
    <div className="intro"><div><div className="sectionKicker">PRICE AUDIT TRAIL</div><h2>Price history</h2><p>Previous approved price rows are retained when a company list is replaced.</p></div></div>
    <div className="catalogToolbar historyToolbar"><label className="search"><Search size={16}/><input aria-label="Search price history" placeholder="Search product, batch or comments..." value={query} onChange={event => setQuery(event.target.value)}/></label><label className="historyCompanyFilter"><span>COMPANY</span><select className="select" aria-label="Filter price history by company" value={companyFilter} onChange={event => setCompanyFilter(event.target.value)}><option value="">All companies</option>{companies.map(item => <option key={item.companyId} value={item.companyId}>{item.companyName}</option>)}</select></label><span className="countPill">{filteredRows.length} records</span></div>
    {error && <p className="error" role="alert">{error}</p>}
    {loading && <p className="catalogState">Loading price history…</p>}
    {!loading && !error && !filteredRows.length && <p className="catalogState">{rows.length ? 'No history records match these filters.' : 'No previous price history is available.'}</p>}
    {!loading && filteredRows.length > 0 && <div className="tableWrap catalogTableWrap"><table className="dataTable historyTable"><thead><tr><th>EFFECTIVE DATE</th><th>COMPANY</th><th>PRODUCT</th><th>PACK</th><th>PRICE EXCL GST</th><th>PRICE INCL GST</th><th>GST %</th><th>MRP</th><th>COMMENTS</th><th>BATCH ID</th></tr></thead><tbody>{filteredRows.map((row, index) => <tr key={`${row.recordId || row.batchId}-${index}`}><td>{formatDate(row.effectiveDate)}</td><td>{companyNames.get(String(row.companyId)) || row.companyId || '—'}</td><td>{row.tradeName || '—'}</td><td>{formatPack(row)}</td><td>{row.priceExclGst ?? row.price ?? '—'}</td><td>{row.priceInclGst ?? '—'}</td><td>{row.gst ?? '—'}</td><td>{row.mrp ?? '—'}</td><td>{row.comments || '—'}</td><td>{row.batchId || '—'}</td></tr>)}</tbody></table></div>}
  </div>;
}
function ProductCatalogue({ items, query, onQueryChange, loading, error, notice, onSync, missingProductCount, readOnly }) {
  return <div className="catalogPage">
    <div className="intro"><div><div className="sectionKicker">PRODUCT MASTER</div><h2>Live product catalogue</h2><p>Products joined with their active company prices. Search technical name, trade name or company.</p></div></div>
    <div className="catalogToolbar"><label className="search"><Search size={16}/><input aria-label="Search product catalogue" placeholder="Search products or company..." value={query} onChange={event => onQueryChange(event.target.value)}/></label><span className="countPill">{items.length} products</span></div>
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    {missingProductCount > 0 && <div className="catalogWarning"><span>{missingProductCount} active product{missingProductCount === 1 ? ' has' : 's have'} a CompanyPrices link but no matching Products row.</span>{!readOnly && <button className="secondary" disabled={loading} onClick={onSync}>{loading ? 'Syncing…' : 'Sync missing Products'}</button>}</div>}
    {loading && <p className="catalogState">Loading live catalogue…</p>}
    {!loading && !error && !items.length && <p className="catalogState">No active products or prices were found in Sheets.</p>}
    {!loading && items.length > 0 && <div className="tableWrap catalogTableWrap"><table className="dataTable"><thead><tr><th>PRODUCT ID</th><th>TRADE NAME</th><th>TECHNICAL NAME</th><th>UNIT</th><th>ACTIVE PRICES</th><th>SYNC STATUS</th></tr></thead><tbody>{items.map((item, index) => <tr key={item.productId || `price-${index}`}><td>{item.productId || '—'}</td><td>{item.tradeNames.join(', ') || '—'}</td><td>{item.technicalName || '—'}</td><td>{item.unit || '—'}</td><td>{item.prices.length}</td><td>{item.productEntryMissing ? 'Missing Products row' : 'Linked'}</td></tr>)}</tbody></table></div>}
  </div>;
}
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function PriceComparison({ rows, query, onQueryChange, strictSearch, onStrictSearchChange, possibleMatches, onConfirmMatch, packOptions, packFilter, onPackFilterChange, loading, error, notice }) {
  const [exportError, setExportError] = useState('');
  const [mobileLayout, setMobileLayout] = useState('grid');
  const [expandedComments, setExpandedComments] = useState([]);
  const [sort, setSort] = useState({ key: '', direction: 'asc' });
  const searchInputRef = useRef(null);
  const columns = useMemo(() => [
    ['Product', 'product', row => row.tradeName || (row.tradeNames || []).join(', ') || ''],
    ['Technical Name', 'technicalName', row => row.technicalName || ''],
    ['Company', 'company', row => row.companyName || ''],
    ['Pack', 'pack', row => formatPack(row) === 'Pack not specified' ? '' : formatPack(row)],
    ['Price Incl GST', 'priceInclGst', row => row.priceInclGst ?? ''],
    ['GST %', 'gst', row => row.gst ?? ''],
    ['MRP', 'mrp', row => row.mrp ?? '']
  ], []);
  const exportColumns = [...columns.map(([label, , getValue]) => [label, getValue]), ['Comments', row => row.comments || '']];
  const sortedRows = useMemo(() => {
    if (!sort.key) return rows;
    const column = columns.find(([, key]) => key === sort.key);
    if (!column) return rows;
    const [, key, getValue] = column;
    const numeric = ['priceInclGst', 'gst', 'mrp'].includes(key);
    return [...rows].sort((a, b) => {
      const left = getValue(a);
      const right = getValue(b);
      const leftEmpty = left === '' || left === null || left === undefined;
      const rightEmpty = right === '' || right === null || right === undefined;
      if (leftEmpty || rightEmpty) return leftEmpty === rightEmpty ? 0 : leftEmpty ? 1 : -1;
      const result = numeric
        ? Number(left) - Number(right)
        : String(left).localeCompare(String(right), undefined, { sensitivity: 'base', numeric: true });
      return sort.direction === 'asc' ? result : -result;
    });
  }, [columns, rows, sort]);

  function toggleSort(key) {
    setSort(current => ({
      key,
      direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc'
    }));
  }

  function toggleComments(recordId) {
    setExpandedComments(current => current.includes(recordId)
      ? current.filter(id => id !== recordId)
      : [...current, recordId]);
  }

  function searchTechnicalName(technicalName) {
    if (!technicalName) return;
    onQueryChange(technicalName);
    searchInputRef.current?.focus();
  }

  function exportExcel() {
    try {
      setExportError('');
      const worksheet = XLSX.utils.aoa_to_sheet([
        exportColumns.map(([label]) => label),
        ...sortedRows.map(row => exportColumns.map(([, getValue]) => getValue(row)))
      ]);
      worksheet['!cols'] = [22, 38, 22, 14, 16, 10, 14, 36].map(wch => ({ wch }));
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Price Comparison');
      XLSX.writeFile(workbook, 'price-comparison.xlsx');
    } catch (exportError) {
      setExportError(`Excel export failed: ${exportError.message}`);
    }
  }

  function exportPdf() {
    let printWindow;
    try {
      setExportError('');
      printWindow = window.open('', '_blank');
      if (!printWindow) throw new Error('Allow pop-ups to print or save this report as PDF.');
      const head = exportColumns.map(([label]) => `<th>${escapeHtml(label)}</th>`).join('');
      const body = sortedRows.map(row => `<tr>${exportColumns.map(([, getValue]) =>
        `<td>${escapeHtml(getValue(row))}</td>`
      ).join('')}</tr>`).join('');
      const selectedPack = packOptions.find(option => option.key === packFilter)?.label || 'All packs';
      printWindow.document.write(`<!doctype html><html><head><title>Price comparison</title><style>
        @page{size:landscape;margin:12mm}body{font:12px Arial,sans-serif;color:#202a36}
        h1{font-size:20px;margin:0 0 6px}p{font-size:10px;color:#596775;margin:0 0 14px}
        table{width:100%;border-collapse:collapse;table-layout:auto}th,td{border:1px solid #dfe4e9;padding:6px 7px;text-align:left;overflow-wrap:anywhere}
        th{background:#f1f4f6;font-size:9px;text-transform:uppercase}td{font-size:9px}
        tr{break-inside:avoid}thead{display:table-header-group}
      </style></head><body><h1>Price comparison</h1><p>Search: ${escapeHtml(query || 'All products')} · Pack: ${escapeHtml(selectedPack)} · ${sortedRows.length} prices · Generated ${escapeHtml(new Date().toLocaleString())}</p><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table><script>window.addEventListener('load',function(){window.focus();window.print();});</script></body></html>`);
      printWindow.document.close();
    } catch (error) {
      if (printWindow && !printWindow.closed) printWindow.close();
      setExportError(error.message || 'PDF export failed.');
    }
  }

  return <div className="catalogPage">
    <div className="intro"><div><div className="sectionKicker">LIVE PRICING</div><h2>Price comparison</h2><p>Search saved product names, technical names and companies to compare the latest prices.</p></div></div>
    <div className="catalogToolbar comparisonToolbar"><label className="search"><Search size={16}/><input ref={searchInputRef} aria-label="Search price comparisons" placeholder="Search products or company..." value={query} onChange={event => onQueryChange(event.target.value)}/></label><label className="strictSearchToggle" title="Matches similar technical names only when composition and formulation agree. Medium-confidence matches need your confirmation."><input type="checkbox" checked={strictSearch} onChange={event => onStrictSearchChange(event.target.checked)}/><span>Intelligent strict search</span></label><label className="packFilter"><span>PACK</span><select className="select" aria-label="Filter by pack" value={packFilter} onChange={event => onPackFilterChange(event.target.value)}><option value="">All packs</option>{packOptions.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}</select></label><div className="comparisonActions"><button type="button" className="secondary" disabled={!rows.length} onClick={exportExcel}><FileSpreadsheet size={15}/>Export Excel</button><button type="button" className="secondary" disabled={!rows.length} onClick={exportPdf}><FileText size={15}/>Export PDF</button></div><span className="countPill">{rows.length} prices</span></div>
    <div className="mobileViewToggle" role="group" aria-label="Choose price comparison layout"><button type="button" className={mobileLayout === 'grid' ? 'selected' : ''} aria-pressed={mobileLayout === 'grid'} onClick={() => setMobileLayout('grid')}>Grid view</button><button type="button" className={mobileLayout === 'normal' ? 'selected' : ''} aria-pressed={mobileLayout === 'normal'} onClick={() => setMobileLayout('normal')}>Normal view</button></div>
    {exportError && <p className="error" role="alert">{exportError}</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    {strictSearch && possibleMatches.length > 0 && <section className="possibleMatches" aria-label="Possible technical-name matches"><div><b>Possible spelling matches</b><p>These are not included automatically. Confirm only if the technical product is the same. Confirmation applies to this search only and is never saved.</p></div>{possibleMatches.map(product => <article key={product.productId}><div><strong>{product.technicalName}</strong><span>{product.unit || 'Unit not specified'} · {Math.round(product.similarity * 100)}% name similarity</span></div><button type="button" className="secondary" onClick={() => onConfirmMatch(product)}>Use this match for this search</button></article>)}</section>}
    {loading && <p className="catalogState">Loading active prices…</p>}
    {!loading && !error && !rows.length && <p className="catalogState">No active prices match this search and pack filter.</p>}
    {!loading && rows.length > 0 && <div className={`tableWrap catalogTableWrap comparisonTableWrap ${mobileLayout}View`}>
      <table className="dataTable comparisonTable"><thead><tr>{columns.map(([label, key]) => <th key={key} aria-sort={sort.key === key ? sort.direction === 'asc' ? 'ascending' : 'descending' : 'none'}><button type="button" className="comparisonSortButton" onClick={() => toggleSort(key)}>{label === 'Technical Name' ? 'TECHNICAL NAME' : label.toUpperCase()}<span aria-hidden="true">{sort.key === key ? sort.direction === 'asc' ? '▲' : '▼' : '↕'}</span></button></th>)}<th>COMMENTS</th></tr></thead><tbody>{sortedRows.map((row, index) => {
        const recordId = row.recordId || `${row.productId}-${index}`;
        const commentsOpen = expandedComments.includes(recordId);
        return <tr key={recordId}>{columns.map(([label, , getValue]) => <td key={label} data-label={label}>{getValue(row) || '—'}</td>)}<td className="commentsCell" data-label="Comments"><button type="button" className="commentsToggle" aria-expanded={commentsOpen} onClick={() => toggleComments(recordId)}>{commentsOpen ? 'Hide comments' : 'Comments'}</button>{!commentsOpen && row.technicalName && <button type="button" className="commentsSearchToggle" aria-label={`Search by technical name ${row.technicalName}`} title={`Search ${row.technicalName}`} onClick={() => searchTechnicalName(row.technicalName)}><Search size={12}/><span>Find</span></button>}{commentsOpen && <span className="commentsText">{row.comments || 'No comments for this price.'}</span>}</td></tr>;
      })}</tbody></table>
      <div className="comparisonCompactList">{sortedRows.map((row, index) => {
        const recordId = row.recordId || `${row.productId}-${index}`;
        const commentsOpen = expandedComments.includes(recordId);
        const productName = row.tradeName || row.tradeNames.join(', ') || '—';
        const pack = formatPack(row) === 'Pack not specified' ? 'Pack —' : formatPack(row);
        return <article className="comparisonCompactRow" key={recordId}>
          <div className="compactIdentity"><strong title={productName}>{productName}</strong><span className="compactTechnical" title={row.technicalName || ''}>{row.technicalName || '—'}</span></div>
          <div className="compactCompany"><strong title={row.companyName || ''}>{row.companyName || '—'}</strong><span>{pack}</span></div>
          <div className="compactPricing"><div className="compactPrice"><b>{row.priceInclGst ?? '—'}</b><span>Incl GST · {row.gst ?? '—'}%</span></div><div className="compactMrp"><b>{row.mrp ?? '—'}</b><span>MRP</span></div></div>
          <div className="compactComments"><button type="button" className="commentsToggle" aria-expanded={commentsOpen} onClick={() => toggleComments(recordId)}>{commentsOpen ? 'Hide comments' : 'Comments'}</button>{!commentsOpen && row.technicalName && <button type="button" className="commentsSearchToggle" aria-label={`Search by technical name ${row.technicalName}`} title={`Search ${row.technicalName}`} onClick={() => searchTechnicalName(row.technicalName)}><Search size={12}/><span>Find</span></button>}{commentsOpen && <span className="commentsText">{row.comments || 'No comments for this price.'}</span>}</div>
        </article>;
      })}</div>
    </div>}
  </div>;
}
function Placeholder({ title, description, comingSoon = false, onBack }) { return <div className="emptyPage"><div className="emptyIcon">{comingSoon ? <Receipt size={26}/> : <Package size={26}/>}</div>{comingSoon && <span className="comingSoonBadge">COMING SOON</span>}<h2>{title}</h2><p>{description}</p><button className="secondary" onClick={onBack}>Go to Price List <ChevronRight size={15}/></button></div>; }
function placeholderDescription(page) {
  const descriptions = {
    Overview: 'A quick view of your companies, active price lists, recent imports and price updates.',
    Companies: 'Manage fertilizer companies, their active price lists and company-specific deletion.',
    'Product catalogue': 'Maintain normalized technical products, units and pack sizes.',
    'Price comparison': 'Search by technical name and compare the latest approved prices across companies.',
    'Price history': 'View permanent monthly price history and compare changes over time.'
  };
  return descriptions[page] || 'This Price List workspace will be available here.';
}
