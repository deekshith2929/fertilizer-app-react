import React, { useEffect, useState } from 'react';
import { ClipboardList, FileText, RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import '../stock-report.css';

const IMAGE_TYPES = [
  { id: 'stamp', label: 'Stamp image' },
  { id: 'signature', label: 'Signature image' },
  { id: 'combined', label: 'Combined stamp + signature' }
];
const RUNTIME_PRODUCT = '__runtime_product__';
const EMPTY_SELECTION = { stamp: false, signature: false, combined: false };
const newRow = id => ({ id, productId: '', technicalName: '', runtimeName: '', opening: '', receipts: '', sales: '' });
const toHundredths = value => Math.round(Number(value || 0) * 100);
const formatQuantity = value => (value / 100).toFixed(2);
const normalizeTechnicalName = name => String(name || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();

function formatReportDate(value) {
  if (!value) return '';
  const [year, month, day] = value.split('-');
  return `${day}/${month}/${year}`;
}

function readAuthorizedImage(file) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a JPG, PNG, or WebP image.');
  }
  if (file.size > 5 * 1024 * 1024) throw new Error('The image must be 5 MB or smaller.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, src: String(reader.result) });
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });
}

export default function StockReportPage() {
  const [reportType, setReportType] = useState('Fertilizer');
  const [products, setProducts] = useState([]);
  const [rows, setRows] = useState([newRow(1)]);
  const [nextId, setNextId] = useState(2);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [stampRequired, setStampRequired] = useState('No');
  const [authorizedSelection, setAuthorizedSelection] = useState(EMPTY_SELECTION);
  const [authorizedImages, setAuthorizedImages] = useState({ stamp: null, signature: null, combined: null });
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const technicalOptions = Array.from(new Map(products.map(product => {
    const technicalName = String(product.technicalName ||
      (product.category === 'Fertilizer' ? product.productName : '') || '').trim().replace(/\s+/g, ' ');
    const key = normalizeTechnicalName(technicalName);
    return key ? [key, { key: `saved:${key}`, technicalName }] : null;
  }).filter(Boolean)).values());

  useEffect(() => {
    let cancelled = false;
    setProducts([]);
    setRows([newRow(1)]);
    setNextId(2);
    setReport(null);
    setError('');
    setLoading(true);
    apiRequest('listBillingProducts').then(result => {
      if (!Array.isArray(result)) throw new Error('The saved product list returned an invalid response.');
      if (!cancelled) setProducts(result.filter(product =>
        (product.active === '' || product.active === undefined || product.active === true ||
          String(product.active).toUpperCase() === 'TRUE') &&
        String(product.category || '').toLowerCase() === reportType.toLowerCase()
      ));
    }).catch(loadError => {
      if (!cancelled) setError(loadError.message || 'Could not load products for this report.');
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [reportType]);

  function updateRow(rowId, patch) {
    setRows(current => current.map(row => row.id === rowId ? { ...row, ...patch } : row));
    setReport(null);
  }

  function changeProduct(rowId, productId) {
    const selectedOption = technicalOptions.find(option => option.key === productId);
    if (productId && productId !== RUNTIME_PRODUCT &&
        rows.some(row => row.id !== rowId && row.productId === productId)) {
      setError('A technical name can only appear once in a stock report.');
      return;
    }
    setError('');
    let updated = rows.map(row => row.id === rowId ? {
      ...row,
      productId,
      technicalName: selectedOption?.technicalName || '',
      runtimeName: ''
    } : row);
    updated = updated.filter((row, index) => row.productId || index === updated.length - 1);
    if (updated[updated.length - 1]?.productId) {
      updated.push(newRow(nextId));
      setNextId(id => id + 1);
    }
    setRows(updated.length ? updated : [newRow(nextId)]);
    setReport(null);
  }

  function updateQuantity(rowId, field, value) {
    if (value !== '' && !/^\d*(?:\.\d{0,2})?$/.test(value)) return;
    updateRow(rowId, { [field]: value });
  }

  function removeRow(rowId) {
    setRows(current => {
      const remaining = current.filter(row => row.id !== rowId && row.productId);
      return [...remaining, newRow(nextId)];
    });
    setNextId(id => id + 1);
    setReport(null);
    setError('');
  }

  async function handleAuthorizedImageChange(imageType, event) {
    const file = event.target.files?.[0];
    setAuthorizedImages(current => ({ ...current, [imageType]: null }));
    setReport(null);
    if (!file) return;
    try {
      const image = await readAuthorizedImage(file);
      setAuthorizedImages(current => ({ ...current, [imageType]: image }));
      setError('');
    } catch (imageError) {
      setError(imageError.message);
      event.target.value = '';
    }
  }

  function toggleAuthorizedImage(imageType, checked) {
    setAuthorizedSelection(current => imageType === 'combined'
      ? { ...EMPTY_SELECTION, combined: checked }
      : { ...current, [imageType]: checked, combined: false });
    setReport(null);
  }

  function generateReport(event) {
    event.preventDefault();
    setError('');
    if (!fromDate || !toDate) return setError('From Date and To Date are required.');
    if (toDate < fromDate) return setError('To Date cannot be earlier than From Date.');
    const selectedRows = rows.filter(row => row.productId);
    if (!selectedRows.length) return setError('Add at least one product to the report.');

    const selectedImageTypes = ['signature', 'stamp', 'combined'].filter(type => authorizedSelection[type]);
    if (stampRequired === 'Yes' && !selectedImageTypes.length) {
      return setError('Select a stamp, signature, or combined image to include in the report.');
    }
    const missingImage = selectedImageTypes.find(type => !authorizedImages[type]);
    if (stampRequired === 'Yes' && missingImage) {
      return setError(`Upload the selected ${IMAGE_TYPES.find(option => option.id === missingImage)?.label.toLowerCase()} to include it in the report.`);
    }

    const reportRows = [];
    const selectedTechnicalNames = new Set();
    for (const row of selectedRows) {
      const technicalName = String(row.productId === RUNTIME_PRODUCT ? row.runtimeName : row.technicalName)
        .trim().replace(/\s+/g, ' ');
      if (!technicalName) return setError('Enter a technical name for each runtime product.');
      const technicalNameKey = normalizeTechnicalName(technicalName);
      if (selectedTechnicalNames.has(technicalNameKey)) {
        return setError(`Technical name "${technicalName}" is included more than once.`);
      }
      selectedTechnicalNames.add(technicalNameKey);
      const values = [row.opening, row.receipts, row.sales];
      if (values.some(value => value !== '' && (!Number.isFinite(Number(value)) || Number(value) < 0))) {
        return setError(`Quantities for ${technicalName} must be zero or greater.`);
      }
      if (values.some(value => value.includes('.') && value.split('.')[1].length > 2)) {
        return setError(`Quantities for ${technicalName} may have at most 2 decimal places.`);
      }
      const opening = toHundredths(row.opening);
      const receipts = toHundredths(row.receipts);
      const total = opening + receipts;
      const sales = toHundredths(row.sales);
      if (sales > total) {
        return setError(`Sales for ${technicalName} cannot exceed opening balance plus receipts (${formatQuantity(total)}).`);
      }
      reportRows.push({
        technicalName,
        opening,
        receipts,
        total,
        sales,
        closing: total - sales
      });
    }

    setReport({
      reportType,
      fromDate,
      toDate,
      stampRequired: stampRequired === 'Yes',
      authorizedImages: stampRequired === 'Yes'
        ? selectedImageTypes.map(type => ({ type, ...authorizedImages[type] }))
        : [],
      rows: reportRows
    });
  }

  return <div className="stockReportPage">
    <div className="intro">
      <div><div className="sectionKicker">INVENTORY MANAGEMENT</div><h2>Stock reports</h2><p>Choose distinct technical names from Billing Products, or add a runtime name. Company, pack size and stock quantities are not stored in the report.</p></div>
    </div>
    <div className="stockReportTabs" role="tablist" aria-label="Choose stock report">
      {['Fertilizer', 'Pesticide'].map(type => <button
        key={type}
        type="button"
        role="tab"
        aria-selected={reportType === type}
        className={reportType === type ? 'chosen' : ''}
        onClick={() => setReportType(type)}
      >{type} Stock Report</button>)}
    </div>
    <section className="panel stockReportControls">
      <form onSubmit={generateReport}>
        <div className="stockReportFields">
          <label>From Date<input type="date" required value={fromDate} onChange={event => { setFromDate(event.target.value); setReport(null); }}/></label>
          <label>To Date<input type="date" required min={fromDate || undefined} value={toDate} onChange={event => { setToDate(event.target.value); setReport(null); }}/></label>
          <label>Authorized Stamp Required<select value={stampRequired} onChange={event => { setStampRequired(event.target.value); setReport(null); }}><option>No</option><option>Yes</option></select></label>
          {stampRequired === 'Yes' && <fieldset className="stockImageOptions">
            <legend>Choose an authorized image to include</legend>
            {IMAGE_TYPES.map(option => {
              const image = authorizedImages[option.id];
              return <label className={`stockImageCard ${authorizedSelection[option.id] ? 'selected' : ''}`} key={option.id}>
                <span><input type="checkbox" checked={authorizedSelection[option.id]} onChange={event => toggleAuthorizedImage(option.id, event.target.checked)}/>{option.label}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" aria-label={`Upload ${option.label.toLowerCase()}`} onChange={event => handleAuthorizedImageChange(option.id, event)}/>
                <small>{image ? `Selected: ${image.name}` : 'JPG, PNG, or WebP · max 5 MB'}</small>
              </label>;
            })}
          </fieldset>}
        </div>
        <div className="stockListHeading"><h3>{reportType} technical names</h3><span className="countPill">{rows.filter(row => row.productId).length} selected</span></div>
        <div className="stockEntryColumns">
          <span>Technical name</span>
          <span>Opening Balance</span>
          <span>Received</span>
          <span>Sales</span>
          <span></span>
        </div>
        {loading && <p className="catalogState"><RefreshCw className="spin" size={15}/> Loading {reportType.toLowerCase()} products…</p>}
        {!loading && technicalOptions.length === 0 && <p className="catalogState">No saved technical names are available for {reportType}. You can still add a runtime name below.</p>}
        {rows.map((row, index) => <div className="stockEntryRow" key={row.id}>
          <label className={`stockProductSelect ${row.productId === RUNTIME_PRODUCT ? 'runtimeSelected' : ''}`}>
            <span className="stockVisuallyHidden">Technical name {index + 1}</span>
            <select aria-label={`Technical name ${index + 1}`} value={row.productId} onChange={event => changeProduct(row.id, event.target.value)} disabled={loading}>
              <option value="">Select a product</option>
              {technicalOptions.map(option => <option
                key={option.key}
                value={option.key}
                disabled={rows.some(item => item.id !== row.id && item.productId === option.key)}
              >{option.technicalName}</option>)}
              <option value={RUNTIME_PRODUCT}>+ Runtime name</option>
            </select>
            {row.productId === RUNTIME_PRODUCT && <input
              aria-label={`Runtime technical name ${index + 1}`}
              className="stockRuntimeName"
              type="text"
              maxLength="200"
              placeholder="Enter technical name"
              value={row.runtimeName}
              onChange={event => updateRow(row.id, { runtimeName: event.target.value })}
            />}
          </label>
          {[
            ['opening', 'Opening balance'],
            ['receipts', 'Received'],
            ['sales', 'Sales']
          ].map(([field, label]) => <input
            key={field}
            aria-label={`${label} for technical name ${index + 1}`}
            className="stockQuantityInput"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            placeholder={label}
            title={label}
            value={row[field]}
            onChange={event => updateQuantity(row.id, field, event.target.value)}
          />)}
          {row.productId
            ? <button type="button" className="stockRemoveRow" aria-label={`Remove product ${index + 1}`} onClick={() => removeRow(row.id)}>×</button>
            : <span/>}
        </div>)}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="stockFormActions"><button className="primary" type="submit" disabled={loading}><ClipboardList size={15}/> Generate Report</button></div>
      </form>
    </section>

    {report && <section className="panel stockReportOutput">
      <div className="stockOutputToolbar"><h3>Report preview</h3><button className="primary" type="button" onClick={() => window.print()}><FileText size={15}/> Print / Save PDF</button></div>
      <div className="stockReportPaper">
        <table className="stockPrintTable">
          <thead>
            <tr><th colSpan="7">NATARAJA FERTILIZERS</th></tr>
            <tr><th colSpan="7">{report.reportType === 'Pesticide' ? 'PL NO:2128/18' : 'AGL NO:CTR/33/ADA/FR/2018/22565'}</th></tr>
            <tr><th colSpan="7">STOCK REPORT OF {report.reportType === 'Pesticide' ? 'PESTICIDES' : 'FERTILIZERS'}</th></tr>
            <tr><th colSpan="7">DATE : {formatReportDate(report.fromDate)} TO {formatReportDate(report.toDate)}</th></tr>
            <tr><th>S.No</th><th>Product Name</th><th>{report.reportType === 'Pesticide' ? 'Opening balance' : 'O/p balance'}</th><th>Receipts</th><th>Total</th><th>Sales</th><th>{report.reportType === 'Pesticide' ? 'Closing Balance(ltr(s)/kg(s))' : 'Closing Balance'}</th></tr>
          </thead>
          <tbody>{report.rows.map((row, index) => <tr key={`${normalizeTechnicalName(row.technicalName)}-${index}`}>
            <td>{index + 1}</td><td>{row.technicalName}</td>
            <td>{formatQuantity(row.opening)}</td><td>{formatQuantity(row.receipts)}</td>
            <td>{formatQuantity(row.total)}</td><td>{formatQuantity(row.sales)}</td><td>{formatQuantity(row.closing)}</td>
          </tr>)}</tbody>
        </table>
        {report.stampRequired && <div className="stockAuthorizedStamp">{report.authorizedImages.map(image => <img
          key={image.type}
          className={`stockAuthorizedImage ${image.type}`}
          src={image.src}
          alt={IMAGE_TYPES.find(option => option.id === image.type)?.label || 'Authorized image'}
        />)}</div>}
      </div>
    </section>}
  </div>;
}
