import { matchesSearch } from './search';
import { useState } from 'react';
import { api, type Scroll } from './api';
import { Badge } from './Badge';
import { PriceCell } from './PriceCell';
import { mesos, parseMesos } from './format';

/** Add scrolls you already had or found to My Items (not a trade). */
export function AddItemsScreen({ scrolls, onDone, onCancel }: { scrolls: Scroll[]; onDone: () => void; onCancel: () => void }) {
  const [qty, setQty] = useState<Record<number, number>>({});
  const [search, setSearch] = useState('');
  const [mode, setMode] = useState<'found' | 'paid'>('found');
  const [paid, setPaid] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const now = new Date();

  const q = search.trim().toLowerCase();
  const visible = scrolls
    .filter((s) => (qty[s.id] ?? 0) > 0 || (q ? matchesSearch(s.displayName, q) : !!s.price))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
  const lines = Object.entries(qty).filter(([, n]) => n > 0).map(([id, n]) => ({ scrollId: Number(id), qty: n }));
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const value = lines.reduce((s, l) => s + l.qty * (scrolls.find((x) => x.id === l.scrollId)?.price?.typical ?? 0), 0);
  const paidNum = parseMesos(paid);
  const canSave = count > 0 && (mode === 'found' || !!paidNum);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api.addItems(lines, mode, mode === 'paid' ? paidNum! : undefined);
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="card">
        <h2>Add items</h2>
        <p className="muted small">Scrolls you already had or found. They go into My Items but don't count as a trade.</p>
        <input className="search" placeholder="Search scrolls… e.g. hat acc 60" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
        {!q && <p className="muted small">Showing scrolls with a price. Search by name to find any scroll.</p>}
      </div>
      <div className="list">
        {visible.map((s) => {
          const n = qty[s.id] ?? 0;
          return (
            <div key={s.id} className={`item add ${n > 0 ? 'picked' : ''}`}>
              <Badge label={s.label} />
              <span className="name">{s.displayName}</span>
              <PriceCell scroll={s} now={now} />
              <span className="qty">
                <button className="secondary" onClick={() => setQty({ ...qty, [s.id]: n - 1 })} disabled={n === 0}>−</button>
                <b>{n}</b>
                <button className="secondary" onClick={() => setQty({ ...qty, [s.id]: n + 1 })}>+</button>
              </span>
            </div>
          );
        })}
        {visible.length === 0 && <div className="muted pad">No scrolls match.</div>}
      </div>

      <div className="bar">
        <div>
          <div className="muted small">Market value ({count} scrolls)</div>
          <div className="big">{mesos(value)}</div>
        </div>
        <div className="modes">
          <label>
            <input type="radio" checked={mode === 'found'} onChange={() => setMode('found')} /> Found / dropped (cost 0)
          </label>
          <label>
            <input type="radio" checked={mode === 'paid'} onChange={() => setMode('paid')} /> Already had, I paid:
          </label>
          {mode === 'paid' && (
            <input className={`asking ${paid.trim() && !paidNum ? 'invalid' : ''}`} placeholder="total, e.g. 30k" value={paid} onChange={(e) => setPaid(e.target.value)} />
          )}
        </div>
        <div className="actions">
          <button onClick={save} disabled={busy || !canSave}>Add to My Items</button>
          <button className="secondary" onClick={onCancel}>Cancel</button>
        </div>
        {error && <div className="msg neg">{error}</div>}
      </div>
    </>
  );
}
