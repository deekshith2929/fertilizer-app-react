import React, { useEffect, useMemo, useState } from 'react';
import {
  Upload, Sprout, LayoutDashboard, Building2, Package, GitCompareArrows,
  FileClock, Settings, Search, CheckCircle2, AlertTriangle, FileSpreadsheet,
  FileText, RefreshCw, Receipt, ClipboardList, Menu, X, ChevronRight, ShieldCheck, Download
} from 'lucide-react';
import Fuse from 'fuse.js';
import { downloadImportTemplate, parseFiles } from '../lib/importer.js';
import { apiRequest } from '../lib/api.js';

const priceNav = [
  ['Overview', LayoutDashboard], ['Companies', Building2], ['Product catalogue', Package],
  ['Import & approval', Upload], ['Price comparison', GitCompareArrows], ['Price history', FileClock]
];
export default function App() {
  const [module, setModule] = useState('Price List');
  const [active, setActive] = useState('Import & approval');
  const [menuOpen, setMenuOpen] = useState(false);
  const [company, setCompany] = useState('');
  const [companies, setCompanies] = useState([]);
  const [companiesLoading, setCompaniesLoading] = useState(true);
  const [companiesError, setCompaniesError] = useState('');
  const [files, setFiles] = useState([]);
  const [records, setRecords] = useState([]);
  const [selectedRecordIds, setSelectedRecordIds] = useState([]);
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
  const isValidPrice = value => value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0;
  const isProductComplete = record => Boolean(record.technicalName?.trim() || record.composition?.trim());
  const validCount = records.filter(r => r.tradeName && isProductComplete(r) && (isValidPrice(r.priceExclGst) || isValidPrice(r.priceInclGst))).length;
  const fuse = useMemo(() => new Fuse(records, { keys: ['tradeName', 'technicalName'], threshold: 0.35 }), [records]);
  const shown = query ? fuse.search(query).map(x => x.item) : records;

  useEffect(() => {
    let cancelled = false;
    apiRequest('listCompanies').then(result => {
      if (!Array.isArray(result)) throw new Error('The company list returned an invalid response.');
      const activeCompanies = result.filter(c => c.active === true || String(c.active).toUpperCase() === 'TRUE')
        .filter(c => c.companyId && c.companyName)
        .sort((a, b) => String(a.companyName).localeCompare(String(b.companyName)));
      if (!cancelled) setCompanies(activeCompanies);
    }).catch(error => {
      if (!cancelled) setCompaniesError(error.message || 'Could not load the company list.');
    }).finally(() => {
      if (!cancelled) setCompaniesLoading(false);
    });
    return () => { cancelled = true; };
  }, []);

  async function importFiles() {
    if (!company) return setNotice('Select a company before importing.');
    if (!files.length) return setNotice('Choose at least one Excel or PDF file.');
    setBusy(true); setNotice('');
    try {
      const result = await parseFiles(files);
      setRecords(result.records.map(r => ({ ...r, company })));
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
      setNotice(`Approved ${validCount} records for ${companyName}; ${result.productsCreated} new product records created and ${result.productsLinked} linked. Previous prices should be retained in history.`);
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
    if (next === 'Price List') setActive('Import & approval');
  }

  return <div className="appShell">
    <aside className="desktopSidebar">
      <Brand />
      <div className="navLabel">WORKSPACE</div>
      <button className={`moduleNav ${module === 'Price List' ? 'active' : ''}`} onClick={() => chooseModule('Price List')}><GitCompareArrows size={18}/><span>Price List</span></button>
      <button className={`moduleNav ${module === 'Billing' ? 'active' : ''}`} onClick={() => chooseModule('Billing')}><Receipt size={18}/><span>Billing</span><em>SOON</em></button>
      <button className={`moduleNav ${module === 'Stock Report' ? 'active' : ''}`} onClick={() => chooseModule('Stock Report')}><ClipboardList size={18}/><span>Stock Report</span><em>SOON</em></button>
      {module === 'Price List' && <div className="subNav">{priceNav.map(([label, Icon]) => <button key={label} className={`navItem ${active === label ? 'selected' : ''}`} onClick={() => setActive(label)}><Icon size={17}/>{label}</button>)}</div>}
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
        <button className={module === 'Billing' ? 'drawerActive' : ''} onClick={() => chooseModule('Billing')}><Receipt/> Billing <em>Coming soon</em></button>
        <button className={module === 'Stock Report' ? 'drawerActive' : ''} onClick={() => chooseModule('Stock Report')}><ClipboardList/> Stock Report <em>Coming soon</em></button>
        {module === 'Price List' && <><div className="drawerTitle">Price List pages</div>{priceNav.map(([label, Icon]) => <button key={label} className={active === label ? 'drawerActive' : ''} onClick={() => {setActive(label);setMenuOpen(false);}}><Icon/> {label}</button>)}</>}
      </div>}

      {module === 'Price List' && <div className="mobileSubNav">{priceNav.map(([label]) => <button key={label} className={active === label ? 'chosen' : ''} onClick={() => setActive(label)}>{label}</button>)}</div>}

      <section className="pageContent">
        {module === 'Price List' && active === 'Import & approval' ? <>
          <div className="intro"><div><div className="sectionKicker">PRICE LIST MANAGEMENT</div><h2>Update a company's price list</h2><p>Upload a new company price list, review the extracted records and approve the batch.</p></div><div className="monthTag">Monthly update</div></div>
          <div className="stepper"><div className="step current"><i>1</i><span>Upload files</span></div><div className="stepLine"/><div className={`step ${records.length ? 'current' : ''}`}><i>2</i><span>Review records</span></div><div className="stepLine"/><div className="step"><i>3</i><span>Approve & replace</span></div></div>
          <div className="panel uploadPanel"><div className="panelHead"><div><h3>1. Company and files</h3><p>One company per import batch. Upload multiple files together.</p></div><span className="secure"><ShieldCheck size={15}/> Existing list protected</span></div>
            <label className="fieldLabel" htmlFor="companySelect">COMPANY</label><select id="companySelect" className="select" value={company} disabled={companiesLoading || !!companiesError || !companies.length || records.length > 0} onChange={e => setCompany(e.target.value)}><option value="">{companiesLoading ? 'Loading companies…' : companiesError ? 'Company list unavailable' : companies.length ? 'Select a company' : 'No active companies listed'}</option>{companies.map(c => <option key={c.companyId} value={c.companyId}>{c.companyName}</option>)}</select>
            {companiesError ? <p className="error">{companiesError}</p> : !companiesLoading && !companies.length ? <p className="panelHint">Add active companies to the spreadsheet’s Companies tab to enable imports.</p> : null}
            <div className="templateRow"><span>Excel columns include Product, Technical Name, Composition, Product Unit, Pack Size, Pack Unit, both prices, GST %, MRP and Comments. Product, Technical Name or Composition, and at least one price are required for approval.</span><button className="secondary" type="button" onClick={downloadImportTemplate}><Download size={15}/> Download Excel template</button></div>
            <label className="dropzone"><input type="file" accept=".xlsx,.xls,.pdf" multiple onChange={e => setFiles(Array.from(e.target.files || []))}/><div className="uploadIcon"><Upload size={22}/></div><b>Choose Excel or PDF files</b><span>Browse files on your device · Multiple files supported</span><div className="fileTypes"><span><FileSpreadsheet size={14}/> XLSX / XLS</span><span><FileText size={14}/> PDF</span></div></label>
            {files.length > 0 && <div className="fileList">{files.map((f, i) => <div className="fileRow" key={`${f.name}-${i}`}><FileText size={16}/><span>{f.name}</span><small>{(f.size / 1024).toFixed(0)} KB</small></div>)}</div>}
            <div className="actions"><button className="primary" disabled={busy} onClick={importFiles}>{busy ? <RefreshCw className="spin" size={16}/> : <Upload size={16}/>} Extract and preview</button></div>
          </div>
          {(records.length > 0 || errors.length > 0) && <div className="panel reviewPanel"><div className="panelHead"><div><h3>2. Review extracted records</h3><p>Check extracted values before approving the company batch.</p></div><div className="countPill">{records.length} records</div></div>
            <div className="stats"><div><small>Extracted</small><b>{records.length}</b></div><div><small>Ready to approve</small><b>{validCount}</b></div><div><small>Needs attention</small><b>{records.length - validCount}</b></div></div>
            {errors.map(e => <p className="error" key={e}><AlertTriangle size={15}/>{e}</p>)}
            <div className="tableTools"><label className="search"><Search size={16}/><input aria-label="Filter imported products" placeholder="Filter imported products..." value={query} onChange={e => setQuery(e.target.value)}/></label><div className="tableActions">{selectedRecordIds.length > 0 && <button className="textButton discardButton" onClick={discardSelectedRecords}>Discard selected ({selectedRecordIds.length})</button>}<button className="textButton" onClick={() => {setRecords([]);setSelectedRecordIds([]);setQuery('');}}>Clear preview</button></div></div>
            <div className="tableWrap"><table><thead><tr><th className="selectionCell"><input className="rowCheckbox" type="checkbox" aria-label="Select all visible products" checked={shown.length > 0 && shown.every(r => selectedRecordIds.includes(r._id))} onChange={toggleVisibleSelection}/></th><th>PRODUCT / TRADE NAME</th><th>TECHNICAL NAME</th><th>COMPOSITION</th><th>PRODUCT UNIT</th><th>PACK SIZE</th><th>PACK UNIT</th><th>PRICE EXCL GST</th><th>PRICE INCL GST</th><th>GST %</th><th>MRP</th><th>COMMENTS</th><th>STATUS</th></tr></thead><tbody>{shown.map(r => { const ready = r.tradeName && isProductComplete(r) && (isValidPrice(r.priceExclGst) || isValidPrice(r.priceInclGst)); return <tr key={r._id}><td className="selectionCell"><input className="rowCheckbox" type="checkbox" aria-label={`Select ${r.tradeName || 'unnamed product'}`} checked={selectedRecordIds.includes(r._id)} onChange={() => toggleRecordSelection(r._id)}/></td><td><input value={r.tradeName} onChange={e => updateRecord(r._id, 'tradeName', e.target.value)} placeholder={r.pdfText ? 'PDF needs mapping' : 'Product name'}/><small className="source">{r.sourceFile} · {r.sourceSheet}</small>{r.pdfText && <details><summary>View extracted PDF text</summary><pre>{r.pdfText}</pre></details>}</td><td><input value={r.technicalName} onChange={e => updateRecord(r._id, 'technicalName', e.target.value)} placeholder="Technical name"/></td><td><input value={r.composition} onChange={e => updateRecord(r._id, 'composition', e.target.value)} placeholder="Composition"/></td><td><input value={r.productUnit} onChange={e => updateRecord(r._id, 'productUnit', e.target.value)} placeholder="e.g. KG"/></td><td><input type="number" min="0" step="any" value={r.packSize} onChange={e => updateRecord(r._id, 'packSize', e.target.value)} placeholder="e.g. 500"/></td><td><select value={r.packUnit || ''} onChange={e => updateRecord(r._id, 'packUnit', e.target.value)}><option value="">Select unit</option>{r.packUnit && !['ML', 'LTR', 'GM', 'KG'].includes(r.packUnit) && <option value={r.packUnit}>Imported: {r.packUnit}</option>}<option value="ML">ML</option><option value="LTR">LTR</option><option value="GM">GM</option><option value="KG">KG</option></select></td><td><input type="number" min="0" step="any" value={r.priceExclGst} onChange={e => updateRecord(r._id, 'priceExclGst', e.target.value)} placeholder="0.00"/></td><td><input type="number" min="0" step="any" value={r.priceInclGst} onChange={e => updateRecord(r._id, 'priceInclGst', e.target.value)} placeholder="0.00"/></td><td><input type="number" min="0" step="any" value={r.gst} onChange={e => updateRecord(r._id, 'gst', e.target.value)} placeholder="%"/></td><td><input type="number" min="0" step="any" value={r.mrp} onChange={e => updateRecord(r._id, 'mrp', e.target.value)} placeholder="0.00"/></td><td><input value={r.comments} onChange={e => updateRecord(r._id, 'comments', e.target.value)} placeholder="Optional notes"/></td><td><span className={`status ${ready ? 'ready' : 'review'}`}>{ready ? 'Ready' : 'Review'}</span></td></tr>;})}</tbody></table></div>
            <div className="approvalBar"><div><b>{validCount} of {records.length} records ready</b><small>Each approved record needs a technical name or composition to create/link its Products entry. Previous prices are retained permanently.</small></div><button className="primary" disabled={busy || !validCount} onClick={approve}><CheckCircle2 size={16}/> Approve & replace</button></div>
          </div>}
          {notice && <div className="notice" role="status">{notice}</div>}
        </> : module === 'Price List' ? <Placeholder title={active} description={placeholderDescription(active)} onBack={() => setActive('Import & approval')} /> : <Placeholder title={module} description={module === 'Billing' ? 'Billing functionality is planned for a later phase. It will use the approved latest company prices.' : 'Monthly stock reporting is planned for a later phase, including opening stock, purchases, date-wise sales and closing stock.'} comingSoon onBack={() => chooseModule('Price List')} />}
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
function Placeholder({ title, description, comingSoon = false, onBack }) { return <div className="emptyPage"><div className="emptyIcon">{comingSoon ? <Receipt size={26}/> : <Package size={26}/>}</div>{comingSoon && <span className="comingSoonBadge">COMING SOON</span>}<h2>{title}</h2><p>{description}</p><button className="secondary" onClick={onBack}>Go to Price List <ChevronRight size={15}/></button></div>; }
function placeholderDescription(page) {
  const descriptions = {
    Overview: 'A quick view of your companies, active price lists, recent imports and price updates.',
    Companies: 'Manage fertilizer companies, their active price lists and company-specific deletion.',
    'Product catalogue': 'Maintain normalized technical products, compositions, units and pack sizes.',
    'Price comparison': 'Search by technical name or composition and compare the latest approved prices across companies.',
    'Price history': 'View permanent monthly price history and compare changes over time.'
  };
  return descriptions[page] || 'This Price List workspace will be available here.';
}
