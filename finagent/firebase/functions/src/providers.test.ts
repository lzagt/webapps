import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INSTRUMENTS, MARKETS, instrumentsOf } from './core/catalog.js';
import { fetchMarket, mockQuotes } from './providers.js';

test('mockQuotes covers all catalog instruments for every market with positive prices', () => {
  const seen = new Set<string>();
  const now = 1_700_000_000_000;
  for (const market of MARKETS) {
    const res = mockQuotes(market, now);
    const expected = instrumentsOf(market);
    assert.equal(res.source, 'mock');
    assert.equal(res.errors.length, 0);
    assert.equal(res.quotes.length, expected.length);
    for (const q of res.quotes) {
      assert.ok(q.price > 0 && Number.isFinite(q.price));
      assert.ok(q.prevPrice && q.prevPrice > 0);
      assert.equal(q.source, 'mock');
      seen.add(q.id);
    }
  }
  assert.equal(seen.size, INSTRUMENTS.length);
});

test('mockQuotes is deterministic within the same minute', () => {
  const a = mockQuotes('crypto', 1_700_000_010_000);
  const b = mockQuotes('crypto', 1_700_000_020_000);
  assert.deepEqual(a, b);
});

test('fetchMarket with mockAll returns mock quotes without network', async () => {
  for (const market of MARKETS) {
    const res = await fetchMarket(market, { mockAll: true });
    assert.equal(res.source, 'mock');
    assert.equal(res.quotes.length, instrumentsOf(market).length);
  }
});
