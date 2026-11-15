import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, ChevronLeft, Edit3, Plus, Receipt, Save, Search, Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api.js';

const emptyProduct = {
  productName: '',
  technicalName: '',
  productCompany: '',
  priceInclGst: '',
  gst: '',
  priceExclGst: '',
  hsnCode: '',
  size: '',
  category: ''
};

function money(value) {
  if (value === '' || value === null || value === undefined || !Number.isFinite(Number(value))) return '';
  return Number(value).toFixed(2);
}

function getCalculatedPrices(values, changedField) {
  const gst = Number(values.gst || 0);
  const rate = 1 + gst / 100;
  const next = { ...values };
  if (changedField === 'priceInclGst' && next.priceInclGst !== '' && rate > 0) {
    next.priceExclGst = money(Number(next.priceInclGst) / rate);
  } else if (changedField === 'priceExclGst' && next.priceExclGst !== '') {
    next.priceInclGst = money(Number(next.priceExclGst) * rate);
  } else if (changedField === 'gst') {
    if (next.priceExclGst !== '') next.priceInclGst = money(Number(next.priceExclGst) * rate);
    else if (next.priceInclGst !== '' && rate > 0) next.priceExclGst = money(Number(next.priceInclGst) / rate);
  }
  return next;
}

function newBillingItem(id) {
  return { id, productName: '', productId: '', rate: '', gst: '', quantity: '1' };
}

function calculateInvoice(items) {
  const taxByRate = new Map();
  const calculatedItems = items.map(item => {
    const grossRate = Number(item.rate);
    const gstRate = Number(item.gst);
    const quantity = Number(item.quantity);
    if (!Number.isFinite(grossRate) || grossRate < 0 ||
        !Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100 ||
        !Number.isSafeInteger(quantity) || quantity < 0) {
      throw new Error('Enter valid non-negative prices, GST rates and whole-number quantities.');
    }

    const grossRatePaise = Math.round(grossRate * 100);
    const grossAmountPaise = Math.round(grossRatePaise * quantity);
    const netRatePaise = Math.round(grossRatePaise * 100 / (100 + gstRate));
    const netAmountPaise = Math.round(netRatePaise * quantity);
    const taxPaise = grossAmountPaise - netAmountPaise;
    const rateKey = String(gstRate);
    const rateTax = taxByRate.get(rateKey) || { rate: gstRate, taxPaise: 0 };
    rateTax.taxPaise += taxPaise;
    taxByRate.set(rateKey, rateTax);
    return {
      ...item,
      gstRate,
      quantity,
      rate: netRatePaise,
      amount: netAmountPaise,
      grossAmount: grossAmountPaise
    };
  });
  const netAmount = calculatedItems.reduce((sum, item) => sum + item.amount, 0);
  const taxGroups = [...taxByRate.values()].sort((a, b) => a.rate - b.rate);
  const cgst = taxGroups.reduce((sum, group) => sum + Math.round(group.taxPaise / 2), 0);
  const sgst = taxGroups.reduce((sum, group) => sum + group.taxPaise - Math.round(group.taxPaise / 2), 0);
  return {
    items: calculatedItems,
    netAmount,
    cgst,
    sgst,
    total: netAmount + cgst + sgst,
    gstRates: taxGroups.map(group => group.rate)
  };
}

function formatAmount(paise) {
  return (Number(paise || 0) / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function formatRate(rate) {
  return formatAmount(rate);
}

function formatPercent(rate) {
  return Number(rate || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

export default function BillingPage() {
  const [tab, setTab] = useState('billing');
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [productQuery, setProductQuery] = useState('');
  const [form, setForm] = useState(emptyProduct);
  const [editingId, setEditingId] = useState('');
  const [items, setItems] = useState(() => [1, 2, 3].map(newBillingItem));
  const [invoiceCalculation, setInvoiceCalculation] = useState(null);

  async function loadProducts() {
    setLoading(true);
    setError('');
    try {
      const result = await apiRequest('listBillingProducts');
      if (!Array.isArray(result)) throw new Error('The saved product list returned an invalid response.');
      setProducts(result);
      return result;
    } catch (loadError) {
      setError(loadError.message || 'Could not load billing products.');
      return null;
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadProducts(); }, []);

  const filteredProducts = useMemo(() => {
    const needle = productQuery.trim().toLowerCase();
    return products.filter(product => !needle || [
      product.productName, product.technicalName, product.productCompany, product.size, product.category, product.hsnCode
    ].some(value => String(value || '').toLowerCase().includes(needle)));
  }, [products, productQuery]);

  function updateProduct(field, value) {
    setForm(current => {
      const next = { ...current, [field]: value };
      if (field === 'productName' && current.category === 'Fertilizer' &&
          (!current.technicalName || current.technicalName === current.productName)) {
        next.technicalName = value;
      }
      if (field === 'category' && value === 'Fertilizer' &&
          (!current.technicalName || current.technicalName === current.productName)) {
        next.technicalName = current.productName;
      }
      return getCalculatedPrices(next, field);
    });
  }

  function startEdit(product) {
    setEditingId(String(product.productId));
    setForm({
      productName: product.productName || '',
      technicalName: product.technicalName || (product.category === 'Fertilizer' ? product.productName || '' : ''),
      productCompany: product.productCompany || '',
      priceInclGst: product.priceInclGst ?? '',
      gst: product.gst ?? '',
      priceExclGst: product.priceExclGst ?? '',
      hsnCode: product.hsnCode || '',
      size: product.size || '',
      category: product.category || ''
    });
    setError('');
    setNotice('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function resetProductForm() {
    setForm(emptyProduct);
    setEditingId('');
  }

  async function saveProduct(event) {
    event.preventDefault();
    if (form.priceInclGst === '' && form.priceExclGst === '') {
      setError('Enter a price including GST or excluding GST.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest('saveBillingProduct', {
        product: {
          ...form,
          technicalName: form.category === 'Fertilizer' && !form.technicalName.trim()
            ? form.productName
            : form.technicalName,
          productId: editingId || undefined
        }
      });
      if (!result?.productId) throw new Error('The server did not confirm saving this product.');
      const refreshedProducts = await loadProducts();
      resetProductForm();
      setNotice(refreshedProducts
        ? (editingId ? 'Product changes saved.' : 'Product added to the billing list.')
        : 'Product saved, but the list could not be refreshed. Reload the page to see the latest data.');
    } catch (saveError) {
      setError(saveError.message || 'Could not save product.');
    } finally {
      setSaving(false);
    }
  }

  function updateItem(id, changes) {
    setItems(current => current.map(item => item.id === id ? { ...item, ...changes } : item));
  }

  function selectProduct(itemId, product) {
    updateItem(itemId, {
      productId: product.productId,
      productName: product.productName,
      rate: product.priceInclGst === '' || product.priceInclGst === null ? '' : String(product.priceInclGst),
      gst: product.gst === '' || product.gst === null || product.gst === undefined ? '' : String(product.gst)
    });
  }

  function addItem() {
    setItems(current => [...current, newBillingItem(Date.now() + Math.random())]);
  }

  function removeItem(itemId) {
    setItems(current => current.length > 1 ? current.filter(item => item.id !== itemId) : current);
  }

  function handleShowInvoicePreview(event) {
    event.preventDefault();
    setError('');
    try {
      setInvoiceCalculation(calculateInvoice(items));
    } catch (calculationError) {
      setError(calculationError.message || 'Could not calculate this invoice.');
    }
  }

  return <div className="billingPage">
    <div className="intro">
      <div><div className="sectionKicker">SALES & INVOICING</div><h2>{tab === 'billing' ? 'Create a bill' : 'Billing products'}</h2><p>{tab === 'billing' ? 'Choose saved products or enter a one-time product and price.' : 'Add, find and edit the products used in billing.'}</p></div>
    </div>
    <div className="billingTabs" role="tablist" aria-label="Billing pages">
      <button type="button" role="tab" aria-selected={tab === 'billing'} className={tab === 'billing' ? 'selected' : ''} onClick={() => {setTab('billing');setError('');setNotice('');}}>Billing form</button>
      <button type="button" role="tab" aria-selected={tab === 'products'} className={tab === 'products' ? 'selected' : ''} onClick={() => {setTab('products');setError('');setNotice('');}}>Products ({products.length})</button>
    </div>
    {error && <p className="error" role="alert"><AlertCircle size={15}/>{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}

    {tab === 'products' ? <section className="panel billingPanel">
      <div className="panelHead"><div><h3>{editingId ? 'Edit product' : 'Add product'}</h3><p>Product name, company and size together must be unique.</p></div>{editingId && <button type="button" className="textButton" onClick={resetProductForm}><X size={14}/> Cancel edit</button>}</div>
      <form className="billingProductForm" onSubmit={saveProduct}>
        <label><span>PRODUCT NAME *</span><input required maxLength="160" value={form.productName} onChange={event => updateProduct('productName', event.target.value)} /></label>
        <label><span>TECHNICAL NAME {['Fertilizer', 'Pesticide'].includes(form.category) ? '*' : ''}</span><input required={['Fertilizer', 'Pesticide'].includes(form.category)} maxLength="200" value={form.technicalName} onChange={event => updateProduct('technicalName', event.target.value)} placeholder={form.category === 'Fertilizer' ? 'Defaults to product name; editable' : 'Required for fertilizer and pesticide'} /></label>
        <label><span>PRODUCT COMPANY *</span><input required maxLength="120" value={form.productCompany} onChange={event => updateProduct('productCompany', event.target.value)} /></label>
        <label><span>PRICE INCL GST</span><input type="number" min="0" step="any" value={form.priceInclGst} onChange={event => updateProduct('priceInclGst', event.target.value)} placeholder="Calculated from excl. price and GST" /></label>
        <label><span>GST %</span><input type="number" min="0" max="100" step="any" value={form.gst} onChange={event => updateProduct('gst', event.target.value)} placeholder="e.g. 5" /></label>
        <label><span>PRICE EXCL GST</span><input type="number" min="0" step="any" value={form.priceExclGst} onChange={event => updateProduct('priceExclGst', event.target.value)} placeholder="Calculated from incl. price and GST" /></label>
        <label><span>HSN CODE</span><input maxLength="32" value={form.hsnCode} onChange={event => updateProduct('hsnCode', event.target.value)} placeholder="Optional" /></label>
        <label><span>PACK SIZE *</span><input required maxLength="40" value={form.size} onChange={event => updateProduct('size', event.target.value)} placeholder="e.g. 50kg, 100ml" /></label>
        <label><span>CATEGORY *</span><select required value={form.category} onChange={event => updateProduct('category', event.target.value)}><option value="">Select category</option><option value="Fertilizer">Fertilizer</option><option value="Pesticide">Pesticide</option><option value="Other">Other</option></select></label>
        <div className="billingFormActions"><button type="submit" className="primary" disabled={saving}>{saving ? 'Saving…' : <><Save size={15}/>{editingId ? 'Save changes' : 'Add product'}</>}</button></div>
      </form>
      <div className="billingListToolbar"><label className="search"><Search size={16}/><input aria-label="Search billing products" placeholder="Search product, company, size..." value={productQuery} onChange={event => setProductQuery(event.target.value)} /></label><span className="countPill">{filteredProducts.length} products</span></div>
      {loading ? <p className="catalogState">Loading billing products…</p> : filteredProducts.length === 0 ? <p className="catalogState">No saved products match this search.</p> :
        <div className="tableWrap"><table className="dataTable billingProductsTable"><thead><tr><th>PRODUCT NAME</th><th>TECHNICAL NAME</th><th>PRODUCT COMPANY</th><th>PRICE INCL GST</th><th>GST %</th><th>PRICE EXCL GST</th><th>HSN CODE</th><th>SIZE</th><th>CATEGORY</th><th>ACTION</th></tr></thead><tbody>
          {filteredProducts.map(product => <tr key={product.productId}><td>{product.productName}</td><td>{product.technicalName || (product.category === 'Fertilizer' ? product.productName : '—')}</td><td>{product.productCompany}</td><td>{product.priceInclGst ?? '—'}</td><td>{product.gst ?? '—'}</td><td>{product.priceExclGst ?? '—'}</td><td>{product.hsnCode || '—'}</td><td>{product.size}</td><td>{product.category || '—'}</td><td><button type="button" className="textButton billingEditButton" onClick={() => startEdit(product)}><Edit3 size={14}/> Edit</button></td></tr>)}
        </tbody></table>
          <div className="billingProductCards">{filteredProducts.map(product => <article className="billingProductCard" key={product.productId}>
            <div className="billingProductCardTitle"><strong>{product.productName}</strong><span>{product.productCompany}</span></div>
            <div className="billingProductCardGrid"><span>Technical name<b>{product.technicalName || (product.category === 'Fertilizer' ? product.productName : '—')}</b></span><span>Price incl GST<b>{product.priceInclGst ?? '—'}</b></span><span>GST %<b>{product.gst ?? '—'}</b></span><span>Price excl GST<b>{product.priceExclGst ?? '—'}</b></span><span>Size<b>{product.size}</b></span><span>HSN code<b>{product.hsnCode || '—'}</b></span><span>Category<b>{product.category || '—'}</b></span></div>
            <button type="button" className="secondary billingCardEdit" onClick={() => startEdit(product)}><Edit3 size={14}/> Edit product</button>
          </article>)}</div>
        </div>}
    </section> : invoiceCalculation ? <BillingInvoicePreview calculation={invoiceCalculation} products={products} onBack={() => setInvoiceCalculation(null)} /> : <form className="panel billingPanel" onSubmit={handleShowInvoicePreview}>
      <div className="panelHead"><div><h3>Items</h3><p>Saved products fill in their GST rate; enter the GST rate for custom items. Price is entered including GST.</p></div><span className="countPill">{items.length} items</span></div>
      {loading && <p className="catalogState">Loading saved products…</p>}
      {!loading && products.length === 0 && <p className="panelHint">No billing products saved yet. Add products in the Products tab, or enter item names and prices below.</p>}
      <div className="billingItems">
        {items.map((item, index) => {
          const matches = item.productName.trim() ? products.filter(product =>
            `${product.productName} ${product.productCompany} ${product.size}`.toLowerCase().includes(item.productName.toLowerCase())
          ).slice(0, 6) : [];
          return <div className="billingItemRow" key={item.id}>
            <div className="billingItemTitle"><span>ITEM {index + 1}</span>{items.length > 1 && <button type="button" className="iconButton" aria-label={`Remove item ${index + 1}`} onClick={() => removeItem(item.id)}><Trash2 size={15}/></button>}</div>
            <label className="billingItemName"><span>PRODUCT / ITEM</span><input required list={`billing-product-options-${item.id}`} value={item.productName} autoComplete="off" placeholder="Search or type a product" onChange={event => updateItem(item.id, { productName: event.target.value, productId: '', rate: '', gst: '' })} /><datalist id={`billing-product-options-${item.id}`}>{products.map(product => <option key={product.productId} value={product.productName} label={`${product.productCompany} · ${product.size}`} />)}</datalist>
              {!item.productId && matches.length > 0 && <div className="billingSuggestions" role="listbox" aria-label="Matching saved products">{matches.map(product => <button type="button" role="option" key={product.productId} onClick={() => selectProduct(item.id, product)}><strong>{product.productName}</strong><span>{product.productCompany} · {product.size} · {product.priceInclGst ?? 'Price not set'}</span></button>)}</div>}
            </label>
            <label><span>PRICE INCL GST</span><input required type="number" min="0" step="any" value={item.rate} placeholder="Price" onChange={event => updateItem(item.id, { rate: event.target.value })} /></label>
            <label><span>GST %</span><input required type="number" min="0" max="100" step="any" value={item.gst} placeholder="GST" onChange={event => updateItem(item.id, { gst: event.target.value })} /></label>
            <label><span>QUANTITY</span><input required type="number" min="0" step="1" value={item.quantity} placeholder="Quantity" onChange={event => updateItem(item.id, { quantity: event.target.value })} /></label>
          </div>;
        })}
      </div>
      <div className="billingFormActions billingItemsActions"><button type="button" className="secondary" onClick={addItem}><Plus size={15}/> Add item</button><button type="submit" className="primary"><Receipt size={15}/> Calculate</button></div>
      <div className="billingPreviewHint"><Check size={15}/> This billing form is temporary and is not saved. Calculation and tax-split rules will be added after you provide them.</div>
    </form>}
  </div>;
}

function BillingInvoicePreview({ calculation, products, onBack }) {
  const preparedItems = calculation.items.map(item => ({
    ...item,
    hsnCode: products.find(product => String(product.productId) === item.productId)?.hsnCode || ''
  }));
  const splitTaxLabel = calculation.gstRates.map(rate => `${formatPercent(rate / 2)}%`).join(' / ');
  return <section className="panel billingInvoice">
    <header className="billingInvoiceTop"><span>Tax Invoice</span><button type="button" onClick={onBack}><ChevronLeft size={15}/> Back to items</button></header>
    <header className="billingInvoiceHeader"><h2>NATARAJA FERTILIZERS</h2><p>D.no.9-293,Bazaar Street,CHINTHAPARTHY - 517 277 Chittoor Dt</p></header>
    <div className="billingInvoiceTableWrap"><table className="billingInvoiceTable"><colgroup><col/><col/><col/><col/><col/><col/><col/></colgroup><thead><tr><th>S.No.</th><th>Particulars</th><th>HSN<br/>CODE</th><th>No. of<br/>Bags</th><th>Qty.</th><th>Rate</th><th>Amount</th></tr></thead><tbody>
      {preparedItems.map((item, index) => <tr key={item.id}><td>{index + 1}</td><td>{item.productName}</td><td>{item.hsnCode}</td><td></td><td>{item.quantity.toLocaleString('en-IN')}</td><td>{formatRate(item.rate)}</td><td>{formatAmount(item.amount)}</td></tr>)}
      <tr className="billingInvoiceSummaryRow"><th>Net<br/>amount</th><td>{formatAmount(calculation.netAmount)}</td><td className="billingInvoiceGst" colSpan="5" rowSpan="4">GST {calculation.gstRates.map(rate => `${formatPercent(rate)}%`).join(' / ')}</td></tr>
      <tr className="billingInvoiceSummaryRow"><th>CGST tax<br/>{splitTaxLabel}</th><td>{formatAmount(calculation.cgst)}</td></tr>
      <tr className="billingInvoiceSummaryRow"><th>SGST tax<br/>{splitTaxLabel}</th><td>{formatAmount(calculation.sgst)}</td></tr>
      <tr className="billingInvoiceSummaryRow"><th>TOTAL</th><td>{formatAmount(calculation.total)}</td></tr>
    </tbody></table></div>
  </section>;
}
