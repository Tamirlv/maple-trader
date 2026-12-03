import type { Scroll } from './api';
import { ago, freshness, mesos } from './format';

/** "4,999 · 2 h ago" plus small tags (slow seller, manual, couldn't read). Details are in the tooltip. */
export function PriceCell({ scroll, now }: { scroll: Scroll; now: Date }) {
  const p = scroll.price;
  if (!p) {
    return <span className="muted small">{scroll.priceStatus === 'no-sales' ? 'no sales yet' : 'no price yet'}</span>;
  }
  const slow = p.source !== 'meowdb' && p.windowHours !== null && p.windowHours > 24;
  const range = p.rangeLow !== null && p.rangeHigh !== null ? ` · usually ${mesos(p.rangeLow)}–${mesos(p.rangeHigh)}` : '';
  const detail =
    p.source === 'manual'
      ? 'Price you set by hand'
      : p.source === 'meowdb'
        ? `${p.windowHours === 168 ? 'Median of the last 7 days' : p.windowHours === 336 ? 'Usual 14-day price' : 'Median of the last 24 hours'} on NiaDB (MeowDB)${p.sampleSize ? `, ${p.sampleSize} prices` : ''}${range}${p.cheapestNow ? ` · cheapest now ${mesos(p.cheapestNow)}` : ''}`
      : p.source === 'market'
        ? `Median sale price on maplestory-classic.com (updated once a day)${range}`
        : `Typical price from mesos.watch, the sales of the last ${p.windowHours ?? '?'} hours${p.sampleSize ? ` (${p.sampleSize} sale${p.sampleSize === 1 ? '' : 's'})` : ''}`;
  return (
    <span className="price" title={detail}>
      <b>{mesos(p.typical)}</b>
      <span className={`age ${freshness(p.fetchedAt, now)}`}> · {ago(p.fetchedAt, now)}</span>
      {p.source === 'manual' && <span className="tag manual">✏️ manual</span>}
      {p.source === 'meowdb' && scroll.meowId && (
        <a className="tag credit-link" href={`https://meowdb.com/msclassic/item-db/${scroll.meowId}`} target="_blank" rel="noopener noreferrer" title="Price data from NiaDB">
          NiaDB
        </a>
      )}
      {slow && p.source !== 'manual' && (
        <span className="tag slow" title={`Sells slowly: it took ${p.windowHours} hours to see enough sales`}>
          🐢 slow
        </span>
      )}
      {scroll.priceStatus === 'unreadable' && <span className="tag bad" title="The last refresh couldn't read a new price">old price</span>}
    </span>
  );
}
