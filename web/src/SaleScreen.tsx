import { useEffect, useState } from 'react';
import { api, type Holding, type Scroll } from './api';
import { Badge } from './Badge';
import { mesos, parseMesos } from './format';
import { lotLabel, saleCost } from './lots';

/**
 * New Sale. Per scroll, − / + sells from the oldest purchases first;
 * "choose which" opens the purchases so you can sell from specific ones.
 */
export function SaleScreen({ scrolls, onCancel, onError }: { scrolls: Scroll[]; onCancel: () => void; onError: (e: unknown) => void }) {
  const [holdings, setHoldings] = useState<Holding[] | null>(null);
  const [qty, setQty] = useState<Record<number, number>>({}); // oldest-first qty per scroll
  const [picks, setPicks] = useState<Record<string, number>>({}); // qty per chosen purchase (lotId)
  const [choosing, setChoosing] = useState<Set<number>>(new Set());
  const [sold, setSold] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    api.holdings().then(setHoldings, onError);
  }, []);

  if (!holdings) return <div className="muted pad">Loading…</div>;
  const byId = new Map(scrolls.map((s) => [s.id, s]));
  const soldNum = parseMesos(sold);

  const picked = (h: Holding) => h.lots.reduce((s, l) => s + (picks[l.id] ?? 0), 0);
  const selling = (h: Holding) => (qty[h.scrollId] ?? 0) + picked(h);

  const lines = holdings.flatMap((h) => [
    ...((qty[h.scrollId] ?? 0) > 0 ? [{ scrollId: h.scrollId, qty: qty[h.scrollId] }] : []),
    ...h.lots.filter((l) => (picks[l.id] ?? 0) > 0).map((l) => ({ scrollId: h.scrollId, qty: picks[l.id], lotId: l.id })),
  ]);
  const cost = holdings.reduce((sum, h) => sum + saleCost(h.lots, qty[h.scrollId] ?? 0, picks), 0);
  const count = holdings.reduce((s, h) => s + selling(h), 0);
  const marketValue = holdings.reduce((sum, h) => sum + selling(h) * (byId.get(h.scrollId)?.price?.typical ?? 0), 0);

  function toggleChoose(id: number) {
    setChoosing((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function save() {
    if (!soldNum) return;
    setBusy(true);
    setError(null);
    try {
      await api.sell(lines, soldNum);
      // Stay on New Sale: clear the form and show what's left.
      const profit = soldNum - cost;
      setDone(`Saved: ${count} scroll${count === 1 ? '' : 's'} for ${mesos(soldNum)} (${profit >= 0 ? '+' : ''}${mesos(profit)})`);
      setQty({});
      setPicks({});
      setChoosing(new Set());
      setSold('');
      setHoldings(await api.holdings());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="card">
        <h2>New Sale</h2>
        {done && <div className="pos">✓ {done}</div>}
        {holdings.length === 0 && <div className="muted pad">You have no scrolls left to sell.</div>}
        <p className="muted small">Pick what you sold. It comes out of your oldest purchases first, or click "choose which" to pick.</p>
        {holdings.map((h) => {
          const s = byId.get(h.scrollId);
          const n = qty[h.scrollId] ?? 0;
          const total = selling(h);
          return (
            <div key={h.scrollId} className={`sale-group ${total > 0 ? 'picked' : ''}`}>
              <div className="item sale">
                {s && <Badge label={s.label} />}
                <span className="name">{s?.displayName ?? `Scroll ${h.scrollId}`}</span>
                <span className="muted small">
                  you hold {h.qty} · market {s?.price ? mesos(s.price.typical) : '—'}
                  {h.lots.length > 1 && (
                    <>
                      {' · '}
                      <a href="#" onClick={(e) => (e.preventDefault(), toggleChoose(h.scrollId))}>
                        {choosing.has(h.scrollId) ? 'hide' : 'choose which'}
                      </a>
                    </>
                  )}
                </span>
                <span className="qty">
                  <button className="secondary" onClick={() => setQty({ ...qty, [h.scrollId]: n - 1 })} disabled={n === 0}>−</button>
                  <b>{total}</b>
                  <button className="secondary" onClick={() => setQty({ ...qty, [h.scrollId]: n + 1 })} disabled={total >= h.qty}>+</button>
                </span>
              </div>
              {choosing.has(h.scrollId) &&
                h.lots.map((l) => {
                  const p = picks[l.id] ?? 0;
                  return (
                    <div key={l.id} className="item sale lot-pick">
                      <span />
                      <span className="small">{lotLabel(l)}</span>
                      <span className="muted small">
                        {l.qty} left · {mesos(l.unitCost)} each
                      </span>
                      <span className="qty">
                        <button className="secondary tiny" onClick={() => setPicks({ ...picks, [l.id]: p - 1 })} disabled={p === 0}>−</button>
                        <b>{p}</b>
                        <button className="secondary tiny" onClick={() => setPicks({ ...picks, [l.id]: p + 1 })} disabled={p >= l.qty || total >= h.qty}>+</button>
                      </span>
                    </div>
                  );
                })}
            </div>
          );
        })}
      </div>
      <div className="bar">
        <div>
          <div className="muted small">Market value ({count} scrolls)</div>
          <div className="big">{mesos(marketValue)}</div>
        </div>
        <div>
          <div className="muted small">They cost you</div>
          <div className="big">{mesos(cost)}</div>
        </div>
        <label>
          <div className="muted small">Sold for</div>
          <input className={`asking ${sold.trim() && !soldNum ? 'invalid' : ''}`} placeholder="e.g. 20000 or 20k" value={sold} onChange={(e) => setSold(e.target.value)} />
        </label>
        <div>
          <div className="muted small">Profit</div>
          <div className={`big ${soldNum ? (soldNum - cost >= 0 ? 'pos' : 'neg') : ''}`}>
            {soldNum ? `${soldNum - cost >= 0 ? '+' : ''}${mesos(soldNum - cost)}` : '—'}
          </div>
        </div>
        <div className="actions">
          <button onClick={save} disabled={busy || lines.length === 0 || !soldNum}>Save sale</button>
          <button className="secondary" onClick={onCancel}>Back to My Items</button>
        </div>
        {error && <div className="msg neg">{error}</div>}
      </div>
    </>
  );
}
