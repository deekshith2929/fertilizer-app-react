import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeIntelligentPriceSearch } from '../src/lib/price-comparison.js';

const products = [
  { productId: 'thiamethoxam', technicalName: 'THIAMETHOXAM 25% WG', tradeNames: ['THIARA'] },
  { productId: 'thiamethaxam', technicalName: 'Thiamethaxam 25% WG', tradeNames: ['THIARA'] },
  { productId: 'thiomethoxam', technicalName: 'THIOMETHOXAM 25% WG', tradeNames: ['THIOGUARD'] },
  { productId: 'wrong-percent', technicalName: 'THIAMETHOXAM 75% WG', tradeNames: ['THIOGUARD-75'] },
  { productId: 'wrong-formulation', technicalName: 'THIAMETHOXAM 25% SG', tradeNames: ['THIOGUARD-SG'] },
  { productId: 'similar-other', technicalName: 'Thiamethoxam 25% EC', tradeNames: ['OTHER'] },
  { productId: 'different-product', technicalName: 'Thiamethrin 25% WG', tradeNames: ['THIAMETHRIN'] }
];

test('intelligent search finds spelling variants with the same composition and formulation', () => {
  const result = analyzeIntelligentPriceSearch(products, 'Thiamethaxam 25% WG');
  assert.deepEqual(result.matches.map(match => match.product.productId).sort(), [
    'thiamethaxam', 'thiamethoxam', 'thiomethoxam'
  ]);
  assert.equal(result.matches.some(match => match.product.productId === 'wrong-percent'), false);
  assert.equal(result.matches.some(match => match.product.productId === 'wrong-formulation'), false);
});

test('specified composition excludes products with a different or missing composition', () => {
  const result = analyzeIntelligentPriceSearch([
    { productId: 'missing', technicalName: 'Thiamethoxam WG' },
    { productId: 'wrong', technicalName: 'Thiamethoxam 75% WG' },
    { productId: 'right', technicalName: 'Thiamethoxam 25% WG' }
  ], 'Thiamethoxam 25% WG');
  assert.deepEqual(result.matches.map(match => match.product.productId), ['right']);
});

test('specified formulation excludes other formulations and missing formulation', () => {
  const result = analyzeIntelligentPriceSearch([
    { productId: 'missing', technicalName: 'Thiamethoxam 25%' },
    { productId: 'sg', technicalName: 'Thiamethoxam 25% SG' },
    { productId: 'wg', technicalName: 'Thiamethoxam 25% WG' }
  ], 'Thiamethoxam 25% WG');
  assert.deepEqual(result.matches.map(match => match.product.productId), ['wg']);
});

test('explicit confirmation includes a possible match only for the current search and after required guards', () => {
  const result = analyzeIntelligentPriceSearch([
    { productId: 'candidate', technicalName: 'Thiamethoxam 25% WG' },
    { productId: 'wrong-percent', technicalName: 'Thiamethoxam 75% WG' },
    { productId: 'wrong-formulation', technicalName: 'Thiamethoxam 25% SG' }
  ], 'Thiamethoxan 25% WG', {
    highThreshold: 0.99,
    mediumThreshold: 0.7,
    confirmedProductIds: ['candidate', 'wrong-percent', 'wrong-formulation']
  });
  assert.deepEqual(result.matches.map(match => match.product.productId), ['candidate']);
  assert.equal(result.matches[0].matchType, 'user-confirmed');
});

test('medium-similarity candidates require explicit confirmation; sheet aliases are not read', () => {
  const result = analyzeIntelligentPriceSearch([{
    productId: 'candidate',
    technicalName: 'Thiamethoxam 25% WG',
    aliases: [{ aliasName: 'Thiamethaxam 25% WG', confirmed: true, active: true }]
  }], 'Thiamethoxan 25% WG', { highThreshold: 0.99, mediumThreshold: 0.7 });
  assert.equal(result.matches.length, 0);
  assert.equal(result.suggestions.length, 1);
  assert.equal(result.suggestions[0].product.productId, 'candidate');
});

test('trade-name differences do not affect technical-name matching', () => {
  const result = analyzeIntelligentPriceSearch([
    { productId: 'one-company', technicalName: 'Thiamethoxam 25% WG', tradeNames: ['Brand A'] },
    { productId: 'another-company', technicalName: 'Thiamethoxam 25% WG', tradeNames: ['Completely Different Brand'] }
  ], 'Thiamethoxam 25% WG');
  assert.equal(result.matches.length, 2);
});

test('strict similarity thresholds are configurable and validated', () => {
  const candidates = [{ productId: 'candidate', technicalName: 'Thiamethoxam 25% WG' }];
  const result = analyzeIntelligentPriceSearch(candidates, 'Thiamethaxam 25% WG', {
    highThreshold: 0.99,
    mediumThreshold: 0.7
  });
  assert.equal(result.matches.length, 0);
  assert.equal(result.suggestions.length, 1);
  assert.throws(() => analyzeIntelligentPriceSearch(candidates, 'Thiamethaxam', {
    highThreshold: 0.5,
    mediumThreshold: 0.7
  }), RangeError);
});
