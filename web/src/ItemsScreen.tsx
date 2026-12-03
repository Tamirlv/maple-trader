import { Fragment, useEffect, useState } from 'react';
import { api, type Holding, type Scroll } from './api';
import { Badge } from './Badge';
import { PriceCell } from './PriceCell';
import { mesos, parseMesos } from './format';
import { lotLabel, marketTotal, saleCost, saleTotal } from './lots';
import { InfoButton } from './ScrollHistory';
import { matchesSearch } from './search';

type SortBy = 'name' | 'each' | 'row';
const SORTS: [SortBy, string][] = [
  ['name', 'Name'],
  ['each', 'Value each'],
  ['row', 'Row value'],
];
const COLS = 7;

/** Sell one scroll right from its row. Sells from the oldest purchases first. */
function QuickSell({ h, s, onSold, onCancel }: { h: Holding; s: Scroll | undefined; onSold: (msg: string) => void; onCancel: () => void }) {
  const [n, setN] = useState(1);
  const [sold, setSold] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'each' | 'total'>('each');
  const typed = parseMesos(sold);
  const soldNum = saleTotal(typed, n, mode);
  const cost = saleCost(h.lots, n, {});
  const profit = soldNum ? soldNum - cost : null;
  const name = s?.displayName ?? `Scroll ${h.scrollId}`;
  const market = marketTotal(n, s?.price);

  async function save(price = soldNum) {
    if (!price || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.sell([{ scrollId: h.scrollId, qty: n }], price);
      onSold(`Sold ${n}× ${name} for ${mesos(price)} (${price - cost >= 0 ? '+' : ''}${mesos(price - cost)})`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <tr className="quick-sell">
      <td colSpan={COLS}>
        <div className="quick-sell-body">
          <b>Sell {name}</b>
          <span className="qty">
            <button className="secondary" onClick={() => setN(n - 1)} disabled={n <= 1}>−</button>
            <b>{n}</b>
            <button className="secondary" onClick={() => setN(n + 1)} disabled={n >= h.qty}>+</button>
            <span className="muted small">of {h.qty}</span>
          </span>
          <span className="row">
            <span className="muted small">Sold for</span>
            <button className={`chip tiny ${mode === 'each' ? 'active' : ''}`} onClick={() => setMode('each')}>each</button>
            <button className={`chip tiny ${mode === 'total' ? 'active' : ''}`} onClick={() => setMode('total')}>total</button>
          </span>
          <label>
            <input
              autoFocus
              className={`asking ${sold.trim() && !typed ? 'invalid' : ''}`}
              placeholder={s?.price ? `market ${mesos(mode === 'each' ? s.price.typical : n * s.price.typical)}` : 'e.g. 20k'}
              value={sold}
              onChange={(e) => setSold(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && save()}
            />
          </label>
          {mode === 'each' && n > 1 && soldNum && <span className="muted small">= {mesos(soldNum)} total</span>}
          <span className="muted small">cost {mesos(cost)}</span>
          <span className={profit === null ? 'muted' : profit >= 0 ? 'pos' : 'neg'}>
            {profit === null ? 'profit —' : `profit ${profit >= 0 ? '+' : ''}${mesos(profit)}`}
          </span>
          <span className="push row">
            {/* Once you type a price, only the button that saves that price is shown, so you can't sell at market by mistake. */}
            {sold.trim() ? (
              <button onClick={() => save()} disabled={busy || !soldNum}>
                Save sale · {soldNum ? mesos(soldNum) : '—'}
              </button>
            ) : (
              <button
                onClick={() => market && save(market)}
                disabled={busy || !market}
                title={market ? `Save the sale at the market price (${mesos(s!.price!.typical)} each)` : 'No market price yet'}
              >
                Sell at market · {market ? mesos(market) : '—'}
              </button>
            )}
            <button className="secondary" onClick={onCancel}>Cancel</button>
          </span>
        </div>
        {error && <div className="neg small">{error}</div>}
      </td>
    </tr>
  );
}

export function ItemsScreen({ scrolls, onNewSale, onAddItems, onError }: { scrolls: Scroll[]; onNewSale: () => void; onAddItems: () => void; onError: (e: unknown) => void }) {
  const [holdings, setHoldings] = useState<Holding[] | null>(null);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [selling, setSelling] = useState<number | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [onlyStore, setOnlyStore] = useState(false);
  async function setInStore(scrollId: number, inStore: boolean) {
    setHoldings((cur) => cur && cur.map((h) => (h.scrollId === scrollId ? { ...h, inStore } : h)));
    try {
      setHoldings(await api.setInStore(scrollId, inStore));
    } catch (e) {
      onError(e);
      load();
    }
  }
  const toggle = (id: number) =>
    setOpen((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const now = new Date();
  const [sortBy, setSortBy] = useState<SortBy>(() => {
    try {
      return (localStorage.getItem('itemsSort') as SortBy) || 'name';
    } catch {
      return 'name';
    }
  });
  function changeSort(next: SortBy) {
    setSortBy(next);
    try {
      localStorage.setItem('itemsSort', next);
    } catch {
      /* remembering is optional */
    }
  }

  const load = () => api.holdings().then(setHoldings, onError);
  useEffect(() => {
    load();
  }, [scrolls]);

  if (!holdings) return <div className="muted pad">Loading…</div>;
  if (holdings.length === 0) {
    return (
      <div className="card empty">
        {done && <div className="pos pad">✓ {done}</div>}
        No scrolls yet. Finish a trade with <b>Mark as done</b>, or add scrolls you already have.
        <div className="pad"><button onClick={onAddItems}>+ Add items</button></div>
      </div>
    );
  }

  const byId = new Map(scrolls.map((s) => [s.id, s]));
  const rows = holdings
    .map((h) => {
      const s = byId.get(h.scrollId);
      const each = s?.price?.typical ?? null;
      return { h, s, each, rowValue: each === null ? null : h.qty * each };
    })
    .filter(({ h, s }) => matchesSearch(s?.displayName ?? `Scroll ${h.scrollId}`, search))
    .filter(({ h }) => !onlyStore || h.inStore)
    .sort((a, b) => {
      const byName = (a.s?.displayName ?? '').localeCompare(b.s?.displayName ?? '');
      if (sortBy === 'each') return (b.each ?? -1) - (a.each ?? -1) || byName;
      if (sortBy === 'row') return (b.rowValue ?? -1) - (a.rowValue ?? -1) || byName;
      return byName;
    });
  const worth = rows.reduce((sum, { h, s }) => sum + h.qty * (s?.price?.typical ?? 0), 0);
  const paid = rows.reduce((sum, { h }) => sum + h.qty * h.avgCost, 0);
  const diff = worth - paid;

  return (
    <>
      <div className="summary card">
        <div>
          <div className="muted small">Worth now</div>
          <div className="big">{mesos(worth)}</div>
        </div>
        <div>
          <div className="muted small">You paid</div>
          <div className="big">{mesos(paid)}</div>
        </div>
        <div>
          <div className="muted small">Difference</div>
          <div className={`big ${diff >= 0 ? 'pos' : 'neg'}`}>{diff >= 0 ? '+' : ''}{mesos(diff)}</div>
        </div>
        <span className="push row">
          <button className="secondary" onClick={onAddItems}>+ Add items</button>
          <button onClick={onNewSale}>New Sale</button>
        </span>
      </div>

      <div className="toolbar">
        <input className="search" placeholder="Search my items… e.g. hat acc 60" value={search} onChange={(e) => setSearch(e.target.value)} />
        <span className="muted small">Sort by:</span>
        {SORTS.map(([id, label]) => (
          <button key={id} className={`chip ${sortBy === id ? 'active' : ''}`} onClick={() => changeSort(id)}>
            {label}
          </button>
        ))}
        <span className="muted small">Show:</span>
        <button className={`chip ${!onlyStore ? 'active' : ''}`} onClick={() => setOnlyStore(false)}>All</button>
        <button className={`chip ${onlyStore ? 'active' : ''}`} onClick={() => setOnlyStore(true)}>
          🏪 In store ({holdings.filter((h) => h.inStore).length})
        </button>
        {done && <span className="pos small push">✓ {done}</span>}
      </div>

      <table className="table card">
        <thead>
          <tr>
            <th>Scroll</th>
            <th className="n">Qty</th>
            <th className="n">Avg cost</th>
            <th>Value each (now)</th>
            <th className="n">Row value</th>
            <th className="n">Gain</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ h, s, rowValue }) => {
            const gain = s?.price ? h.qty * (s.price.typical - h.avgCost) : null;
            const isOpen = open.has(h.scrollId);
            return (
              <Fragment key={h.scrollId}>
                <tr className="holding" onClick={() => toggle(h.scrollId)} title="Show each purchase">
                  <td>
                    <span className="caret">{isOpen ? '▾' : '▸'}</span> {s && <Badge label={s.label} />} {s?.displayName ?? `Scroll ${h.scrollId}`}{' '}
                    {s && <InfoButton scroll={s} />}
                    {h.inStore && <span className="tag store">In store</span>}
                  </td>
                  <td className="n">{h.qty}</td>
                  <td className="n">{mesos(h.avgCost)}</td>
                  <td>{s ? <PriceCell scroll={s} now={now} /> : '—'}</td>
                  <td className="n">{rowValue === null ? <span className="muted">—</span> : <b>{mesos(rowValue)}</b>}</td>
                  <td className={`n ${gain === null ? 'muted' : gain >= 0 ? 'pos' : 'neg'}`}>
                    {gain === null ? 'no price' : `${gain >= 0 ? '+' : ''}${mesos(gain)}`}
                  </td>
                  <td className="n nowrap">
                    <label className="store-check small" title="Tick when this scroll is listed in your store" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={!!h.inStore} onChange={(e) => setInStore(h.scrollId, e.target.checked)} /> 🏪
                    </label>{' '}
                    <button
                      className={selling === h.scrollId ? '' : 'secondary'}
                      onClick={(e) => {
                        e.stopPropagation();
                        setDone(null);
                        setSelling(selling === h.scrollId ? null : h.scrollId);
                      }}
                    >
                      Sell
                    </button>
                  </td>
                </tr>
                {selling === h.scrollId && (
                  <QuickSell
                    key={`sell-${h.scrollId}`}
                    h={h}
                    s={s}
                    onCancel={() => setSelling(null)}
                    onSold={(msg) => {
                      setSelling(null);
                      setDone(msg);
                      load();
                    }}
                  />
                )}
                {isOpen &&
                  h.lots.map((l) => {
                    const lotGain = s?.price ? l.qty * (s.price.typical - l.unitCost) : null;
                    return (
                      <tr key={l.id} className="lot">
                        <td className="muted small">{lotLabel(l)}</td>
                        <td className="n small">{l.qty}</td>
                        <td className="n small">{mesos(l.unitCost)} each</td>
                        <td></td>
                        <td className="n small muted">{s?.price ? mesos(l.qty * s.price.typical) : ''}</td>
                        <td className={`n small ${lotGain === null ? 'muted' : lotGain >= 0 ? 'pos' : 'neg'}`}>
                          {lotGain === null ? '' : `${lotGain >= 0 ? '+' : ''}${mesos(lotGain)}`}
                        </td>
                        <td></td>
                      </tr>
                    );
                  })}
              </Fragment>
            );
          })}
          {rows.length === 0 && (
            <tr>
              <td colSpan={COLS} className="muted pad">
                {onlyStore && !search.trim() ? 'Nothing is ticked as in your store.' : `Nothing in your items matches "${search}".`}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </>
  );
}
