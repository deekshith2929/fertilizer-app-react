const FORMULATIONS = [
  'WG', 'SG', 'WP', 'EC', 'SC', 'SL', 'OD', 'CS', 'GR', 'DP', 'WDG',
  'FS', 'ZC', 'EW', 'SE', 'SP', 'ME', 'ULV', 'RB', 'DS'
];

function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function getComposition(value) {
  return [...String(value ?? '').matchAll(/(\d+(?:\.\d+)?)\s*%/g)]
    .map(match => String(Number(match[1])))
    .sort((a, b) => Number(a) - Number(b));
}

function getFormulations(value) {
  const normalized = String(value ?? '').toLocaleUpperCase().replace(/\./g, '');
  const tokens = normalized.match(/[A-Z0-9]+/g) || [];
  return FORMULATIONS.filter(formulation => tokens.includes(formulation)).sort();
}

function getTechnicalCore(value) {
  let core = String(value ?? '').replace(/\d+(?:\.\d+)?\s*%/g, ' ');
  const formulations = getFormulations(core);
  if (formulations.length) {
    const formulationPattern = new RegExp(`\\b(?:${FORMULATIONS.join('|')})\\b`, 'gi');
    core = core.replace(/\./g, '').replace(formulationPattern, ' ');
  }
  return normalizeText(core).replace(/\s/g, '');
}

function levenshteinDistance(left, right) {
  if (left === right) return 0;
  if (!left.length) return right.length;
  if (!right.length) return left.length;

  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      current[rightIndex] = Math.min(
        current[rightIndex - 1] + 1,
        previous[rightIndex] + 1,
        previous[rightIndex - 1] + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1)
      );
    }
    previous = current;
  }
  return previous[right.length];
}

function similarity(left, right) {
  if (!left || !right) return 0;
  return 1 - levenshteinDistance(left, right) / Math.max(left.length, right.length);
}

function hasSameRequiredCompositionAndFormulation(queryDetails, candidateDetails) {
  if (queryDetails.composition.length &&
      JSON.stringify(queryDetails.composition) !== JSON.stringify(candidateDetails.composition)) return false;
  if (queryDetails.formulations.length &&
      JSON.stringify(queryDetails.formulations) !== JSON.stringify(candidateDetails.formulations)) return false;
  return true;
}

function analyzeProduct(product, queryDetails, thresholds, confirmedProductIds) {
  const technicalName = String(product.technicalName || '');
  const productDetails = {
    composition: getComposition(technicalName),
    formulations: getFormulations(technicalName)
  };
  if (!hasSameRequiredCompositionAndFormulation(queryDetails, productDetails)) {
    return { status: 'excluded', reason: 'Composition or formulation does not match.' };
  }

  const queryCore = getTechnicalCore(queryDetails.value);
  if (!queryCore) return { status: 'excluded', reason: 'Search needs a technical-name component.' };

  const canonicalCore = getTechnicalCore(technicalName);
  if (confirmedProductIds.has(String(product.productId || ''))) {
    return { status: 'match', score: 1, matchType: 'user-confirmed' };
  }

  const score = similarity(queryCore, canonicalCore);
  const scoreWeight = 0.8 +
    (queryDetails.composition.length ? 0.1 : 0) +
    (queryDetails.formulations.length ? 0.1 : 0);
  const weightedScore = (
    score * 0.8 +
    (queryDetails.composition.length ? 0.1 : 0) +
    (queryDetails.formulations.length ? 0.1 : 0)
  ) / scoreWeight;
  if (weightedScore >= thresholds.high) return { status: 'match', score: weightedScore, matchType: 'similarity' };
  if (weightedScore >= thresholds.medium) return { status: 'suggestion', score: weightedScore, matchType: 'possible-spelling' };
  return { status: 'excluded', score: weightedScore, reason: 'Technical-name similarity is too low.' };
}

export function analyzeIntelligentPriceSearch(products, query, options = {}) {
  const value = String(query ?? '').trim();
  if (!value) return { matches: products.map(product => ({ product, score: 1, matchType: 'unfiltered' })), suggestions: [] };

  const thresholds = {
    high: options.highThreshold ?? 0.86,
    medium: options.mediumThreshold ?? 0.72
  };
  if (thresholds.medium < 0 || thresholds.high > 1 || thresholds.medium > thresholds.high) {
    throw new RangeError('Similarity thresholds must satisfy 0 <= medium <= high <= 1.');
  }
  const queryDetails = {
    value,
    composition: getComposition(value),
    formulations: getFormulations(value)
  };
  const confirmedProductIds = new Set((options.confirmedProductIds || []).map(String));
  const matches = [];
  const suggestions = [];

  products.forEach(product => {
    const result = analyzeProduct(product, queryDetails, thresholds, confirmedProductIds);
    if (result.status === 'match') matches.push({ product, score: result.score, matchType: result.matchType });
    if (result.status === 'suggestion') suggestions.push({ product, score: result.score, matchType: result.matchType });
  });

  return { matches, suggestions };
}

export function matchesStrictPriceQuery(product, query, options) {
  return analyzeIntelligentPriceSearch([product], query, options).matches.length > 0;
}
