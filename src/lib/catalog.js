function buildLegacyCatalog(prices, companies) {
  if (!Array.isArray(prices) || !Array.isArray(companies)) {
    throw new Error('The live price or company list returned an invalid response.');
  }

  const companyNames = new Map(
    companies.map(company => [String(company.companyId), company.companyName || String(company.companyId)])
  );
  const catalog = new Map();
  prices.forEach(price => {
    const productId = String(price.productId || '');
    const key = productId || String(price.recordId);
    if (!catalog.has(key)) {
      catalog.set(key, {
        productId,
        technicalName: price.technicalName || '',
        unit: price.unit || '',
        tradeNames: [],
        prices: [],
        productEntryMissing: false
      });
    }

    const product = catalog.get(key);
    if (price.tradeName && !product.tradeNames.includes(price.tradeName)) {
      product.tradeNames.push(price.tradeName);
    }
    product.prices.push({
      recordId: price.recordId,
      companyId: price.companyId,
      companyName: companyNames.get(String(price.companyId)) || String(price.companyId || ''),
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

  return {
    items: Array.from(catalog.values()),
    missingProductCount: 0,
    legacyMode: true
  };
}

export async function loadProductCatalog(apiRequest) {
  try {
    const catalog = await apiRequest('getProductCatalog');
    if (!catalog || !Array.isArray(catalog.items)) {
      throw new Error('The product catalogue returned an invalid response.');
    }
    return { ...catalog, legacyMode: false };
  } catch (error) {
    if (!/unsupported action/i.test(error.message || '')) throw error;
    const [prices, companies] = await Promise.all([
      apiRequest('listCompanyPrices'),
      apiRequest('listCompanies')
    ]);
    return buildLegacyCatalog(prices, companies);
  }
}
