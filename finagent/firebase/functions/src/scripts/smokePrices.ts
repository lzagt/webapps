/**
 * Live check of the public price providers (no Firebase needed):
 *   npm run smoke:prices
 *   FINNHUB_API_KEY=xxx npm run smoke:prices
 */
import { fetchCoinbase, fetchEcbForex, fetchMarket, type FetchResult } from '../providers.js';
import { getInstrument } from '../core/catalog.js';

function show(name: string, r: FetchResult) {
  console.log(`\n== ${name} (${r.source}): ${r.quotes.length} quotes, ${r.errors.length} errors`);
  for (const q of r.quotes) {
    const inst = getInstrument(q.id)!;
    const shown = inst.inverse ? 1 / q.price : q.price;
    const chg = q.prevPrice ? (((q.price - q.prevPrice) / q.prevPrice) * 100).toFixed(2) + '%' : '-';
    console.log(`${inst.label.padEnd(9)} ${shown.toPrecision(6).padStart(12)}  ${chg.padStart(8)}  ${new Date(q.asOf).toISOString()}`);
  }
  for (const e of r.errors) console.log('  ! ' + e);
}

show('stock', await fetchMarket('stock', { finnhubKey: process.env.FINNHUB_API_KEY }));
show('forex', await fetchEcbForex());
show('crypto', await fetchCoinbase());
