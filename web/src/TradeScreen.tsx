import { matchesSearch } from './search';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, type Label, type Scroll, type TargetTier } from './api';
import { pctForTotal } from './tiers';
import { Badge } from './Badge';
import { LOAD_ALL_EVENT } from './RefreshButton';
import { PriceCell } from './PriceCell';
import { InfoButton } from './ScrollHistory';
import { mesos, needsFetch, parseMesos, verdict } from './format';

const LABELS: Label[] = ['10%', '60%', '100%', 'Chaos', 'Star', 'Crafting'];

interface Props {
  scrolls: Scroll[];
  targetTiers: TargetTier[];
  reloadScrolls: () => Promise<void>;
  onError: (e: unknown) => void;
}

export function TradeScreen({ scrolls, targetTiers, reloadScrolls, onError }: Props) {
  const [qty, setQty] = useState<Record<number, number>>({});
  const [asking, setAsking] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Label | null>(null);
  const [onlyPriced, setOnlyPriced] = useState(() => {
    try {
      return localStorage.getItem('onlyPriced') !== 'false';
    } catch {
      return true;
    }
  });
  function toggleOnlyPriced() {
    const next = !onlyPriced;
    setOnlyPriced(next);
    try {
      localStorage.setItem('onlyPriced', String(next));
    } catch {
      /* remembering the choice is optional */
    }
  }
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [now, setNow] = useState(new Date());
  // Buttons stay off until the saved draft has loaded, so an early click can't be overwritten.
  const [ready, setReady] = useState(false);
  const tradeId = useRef<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fetching = useRef(new Set<number>());

  const askingNum = parseMesos(asking);
  const askingInvalid = asking.trim() !== '' && askingNum === null;
  const pickedLines = () => Object.entries(qty).filter(([, q]) => q > 0).map(([id, q]) => ({ scrollId: Number(id), qty: q }));

  // Latest values for the save that may run after unmount.
  const latest = useRef({ lines: pickedLines(), asking: askingInvalid ? null : askingNum });
  latest.current = { lines: pickedLines(), asking: askingInvalid ? null : askingNum };

  function saveNow() {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const { lines, asking: a } = latest.current;
    api.saveDraft(lines, a, tradeId.current).then(
      (d) => (tradeId.current = d.id),
      (e) => {
        // 409: this trade was finished meanwhile; the late save is correctly ignored.
        if (!/already done/.test((e as Error).message)) onError(e);
      },
    );
  }

  function cancelSave() {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
  }

  // Load the saved draft once; on leaving the screen, save any edit still waiting.
  useEffect(() => {
    api.draft().then((d) => {
      tradeId.current = d.id;
      setQty(Object.fromEntries(d.lines.map((l) => [l.scrollId, l.qty])));
      setAsking(d.askingPrice ? String(d.askingPrice) : '');
      setReady(true);
    }, onError);
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => {
      clearInterval(t);
      if (saveTimer.current) saveNow();
    };
  }, []);

  // Save the draft 300 ms after the last change.
  useEffect(() => {
    if (!ready || busy) return;
    cancelSave();
    saveTimer.current = setTimeout(saveNow, 300);
  }, [qty, asking]);

  const byId = useMemo(() => new Map(scrolls.map((s) => [s.id, s])), [scrolls]);

  async function change(s: Scroll, delta: number) {
    setQty((cur) => ({ ...cur, [s.id]: Math.max(0, (cur[s.id] ?? 0) + delta) }));
    setMessage(null);
    if (delta > 0 && needsFetch(s.price, new Date()) && !fetching.current.has(s.id)) {
      fetching.current.add(s.id);
      try {
        await api.fetchScroll(s.id);
        await reloadScrolls();
      } catch (e) {
        if (!/running/.test((e as Error).message)) setMessage(`Couldn't update ${s.displayName}: ${(e as Error).message}`);
      } finally {
        fetching.current.delete(s.id);
      }
    }
  }

  async function star(s: Scroll) {
    try {
      await api.patchScroll(s.id, { starred: !s.starred });
      await reloadScrolls();
    } catch (e) {
      onError(e);
    }
  }

  async function finish() {
    if (!askingNum) return;
    setBusy(true);
    cancelSave();
    try {
      // One call with the final state: no pending draft save can race it.
      await api.finishDraft(pickedLines(), askingNum);
      tradeId.current = null;
      setQty({});
      setAsking('');
      setMessage('✅ Trade saved. The scrolls are in My Items.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    cancelSave();
    tradeId.current = null;
    setQty({});
    setAsking('');
    setMessage(null);
    await api.clearDraft().catch(onError);
  }

  if (scrolls.length === 0) {
    return <div className="card empty">Press <b>🔄 Refresh prices</b> to load the prices.</div>;
  }

  const q = search.trim().toLowerCase();
  // "Only with price" hides unpriced scrolls, except while searching or once they're in the trade.
  const priceOk = (s: Scroll) => !onlyPriced || !!q || !!s.price || (qty[s.id] ?? 0) > 0;
  const visible = scrolls
    .filter((s) => (!filter || s.label === filter) && (!q || matchesSearch(s.displayName, q)) && priceOk(s))
    .sort((a, b) => Number(b.starred) - Number(a.starred) || a.displayName.localeCompare(b.displayName));
  const hiddenCount = scrolls.filter((s) => (!filter || s.label === filter) && !priceOk(s)).length;

  // Live totals from current prices (the server computes the same when the draft is saved).
  const lines = Object.entries(qty).filter(([, n]) => n > 0);
  const totalValue = lines.reduce((sum, [id, n]) => sum + n * (byId.get(Number(id))?.price?.typical ?? 0), 0);
  const unpriced = lines.filter(([id]) => !byId.get(Number(id))?.price).length;
  const count = lines.reduce((s, [, n]) => s + n, 0);
  // The level (70%, 75%, ... 90%) is picked by the whole trade's total value.
  const targetPct = pctForTotal(totalValue, targetTiers);
  const levelsHint = [...targetTiers].sort((a, b) => a.from - b.from).map((t) => `from ${mesos(t.from)}: ${t.pct}%`).join('\n');
  const v = askingNum && askingNum > 0 ? verdict(totalValue, askingNum, targetPct) : null;

  return (
    <div className="trade">
      <div className="toolbar">
        <input className="search" placeholder="Search… e.g. one handed axe 10" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
        {LABELS.map((l) => (
          <button key={l} className={`chip ${filter === l ? 'active' : ''}`} onClick={() => setFilter(filter === l ? null : l)}>
            {l === 'Star' ? '⭐ Stars' : l === 'Crafting' ? '⚗️ Crafting' : l}
          </button>
        ))}
        <button className={`chip ${onlyPriced ? 'active' : ''}`} onClick={() => toggleOnlyPriced()} title="Hide scrolls that have no price yet (searching still finds them)">
          Only with price
        </button>
      </div>

      <div className="list">
        {visible.map((s) => {
          const n = qty[s.id] ?? 0;
          return (
            <div key={s.id} className={`item ${n > 0 ? 'picked' : ''}`}>
              <button className="star" onClick={() => star(s)} title="Star: always refresh this scroll">
                {s.starred ? '⭐' : '☆'}
              </button>
              <Badge label={s.label} />
              <span className="name">
                {s.displayName} <InfoButton scroll={s} />
              </span>
              <PriceCell scroll={s} now={now} />
              <span className="cheapest muted">{s.price?.cheapestNow ? `cheapest now ${mesos(s.price.cheapestNow)}` : ''}</span>
              <span className="qty">
                <button className="secondary" onClick={() => change(s, -1)} disabled={!ready || n === 0}>−</button>
                <b>{n}</b>
                <button className="secondary" onClick={() => change(s, 1)} disabled={!ready}>+</button>
              </span>
            </div>
          );
        })}
        {visible.length === 0 && <div className="muted pad">No scrolls match.</div>}
        {hiddenCount > 0 && (
          <div className="muted small pad">
            {hiddenCount} scrolls without a price are hidden. Search by name to find one,{' '}
            <a href="#" onClick={(e) => (e.preventDefault(), window.dispatchEvent(new Event(LOAD_ALL_EVENT)))}>load all prices (about 5 min)</a>, or{' '}
            <a href="#" onClick={(e) => (e.preventDefault(), toggleOnlyPriced())}>show all</a>.
          </div>
        )}
      </div>

      <div className="bar">
        {lines.length > 0 && (
          <table className="picked-list">
            <tbody>
              {lines.map(([id, n]) => {
                const s = byId.get(Number(id));
                const each = s?.price?.typical ?? null;
                return (
                  <tr key={id}>
                    <td>{s && <Badge label={s.label} />}</td>
                    <td className="name">{s?.displayName ?? `Scroll ${id}`}</td>
                    <td className="n">× {n}</td>
                    <td className="n muted">{each === null ? 'no price' : `${mesos(each)} each`}</td>
                    <td className="n"><b>{each === null ? '—' : mesos(n * each)}</b></td>
                    <td>
                      <button className="secondary tiny" onClick={() => setQty((cur) => ({ ...cur, [id]: 0 }))} title="Remove from trade">✕</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <div>
          <div className="muted small">Total value ({count} scrolls)</div>
          <div className="big">{mesos(totalValue)}</div>
          {unpriced > 0 && <div className="warn small">⚠️ {unpriced} scroll type{unpriced === 1 ? ' has' : 's have'} no price</div>}
        </div>
        <div className="offer" title={`Most to pay, by the trade's total value (change in Settings):\n${levelsHint}`}>
          <div className="small">Offer up to ({targetPct}%)</div>
          <div className="big">{mesos(Math.round((totalValue * targetPct) / 100))}</div>
        </div>
        <label>
          <div className="muted small">Seller asks</div>
          <input className={`asking ${askingInvalid ? 'invalid' : ''}`} placeholder="e.g. 45000 or 45k" value={asking} onChange={(e) => setAsking(e.target.value)} />
        </label>
        <div>
          <div className="muted small">Profit if resold</div>
          <div className="big">{v ? `${v.profit >= 0 ? '+' : ''}${mesos(v.profit)} (${v.profitPct}%)` : '—'}</div>
        </div>
        <div className={`verdict ${v ? (v.good ? 'good' : 'bad') : ''}`}>
          {v ? (
            <>
              <div className="big">{v.good ? '🟢 GOOD DEAL' : '🔴 TOO EXPENSIVE'}</div>
              <div className="small">max you should pay: {mesos(v.maxPay)} ({targetPct}%)</div>
            </>
          ) : (
            <div className="muted small">Enter the seller's price to see the verdict</div>
          )}
        </div>
        <div className="actions">
          <button onClick={finish} disabled={busy || count === 0 || !askingNum}>Mark as done</button>
          <button className="secondary" onClick={clear} disabled={busy}>Clear</button>
        </div>
        {message && <div className="msg">{message}</div>}
      </div>
    </div>
  );
}
