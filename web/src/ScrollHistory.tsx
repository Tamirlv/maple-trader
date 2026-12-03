import { useEffect, useState } from 'react';
import { api, type Scroll, type ScrollEvent, type ScrollHistory } from './api';
import { Badge } from './Badge';
import { mesos } from './format';

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Small ⓘ button that opens the scroll's buy/sell history. */
export function InfoButton({ scroll }: { scroll: Scroll }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="info"
        title="History of this scroll"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
      >
        ⓘ
      </button>
      {open && <ScrollHistoryDialog scroll={scroll} onClose={() => setOpen(false)} />}
    </>
  );
}

function Row({ e }: { e: ScrollEvent }) {
  if (e.kind === 'bought') {
    return (
      <tr>
        <td className="muted small">{when(e.at)}</td>
        <td>Bought</td>
        <td className="n">{e.qty}</td>
        <td className="n">{mesos(e.unitCost)}</td>
        <td className="small muted">{e.withOthers ? `part of a ${mesos(e.paid)} trade` : `paid ${mesos(e.paid)}`}</td>
        <td></td>
      </tr>
    );
  }
  if (e.kind === 'added') {
    return (
      <tr>
        <td className="muted small">{e.at ? when(e.at) : '—'}</td>
        <td>{e.unitCost === null ? 'Added' : e.source === 'found' ? 'Found' : 'Added (paid)'}</td>
        <td className="n">{e.qty}</td>
        <td className="n">{e.unitCost === null ? <span className="muted">—</span> : mesos(e.unitCost)}</td>
        <td className="small muted">{e.note ?? 'still have'}</td>
        <td></td>
      </tr>
    );
  }
  return (
    <tr>
      <td className="muted small">{when(e.at)}</td>
      <td>Sold</td>
      <td className="n">{e.qty}</td>
      <td className="n">{e.withOthers ? <span className="muted">—</span> : mesos(e.salePrice / e.qty)}</td>
      <td className="small muted">{e.withOthers ? `part of a ${mesos(e.salePrice)} sale · cost ${mesos(e.cost)}` : `for ${mesos(e.salePrice)} · cost ${mesos(e.cost)}`}</td>
      <td className={`n ${e.profit === null ? '' : e.profit >= 0 ? 'pos' : 'neg'}`}>
        {e.profit === null ? '' : `${e.profit >= 0 ? '+' : ''}${mesos(e.profit)}`}
      </td>
    </tr>
  );
}

export function ScrollHistoryDialog({ scroll, onClose }: { scroll: Scroll; onClose: () => void }) {
  const [h, setH] = useState<ScrollHistory | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.scrollHistory(scroll.id).then(setH, (e) => setError((e as Error).message));
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [scroll.id]);

  const profit = h?.events.reduce((s, e) => s + (e.kind === 'sold' && e.profit !== null ? e.profit : 0), 0) ?? 0;

  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog card" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`History of ${scroll.displayName}`}>
        <div className="dialog-head">
          <Badge label={scroll.label} />
          <h2>{scroll.displayName}</h2>
          <button className="secondary push" onClick={onClose} title="Close">✕</button>
        </div>
        {error && <div className="neg">{error}</div>}
        {!h && !error && <div className="muted">Loading…</div>}
        {h && h.events.length === 0 && <div className="muted pad">You haven't bought or sold this scroll yet.</div>}
        {h && h.events.length > 0 && (
          <>
            <div className="summary">
              <div><div className="muted small">Bought / added</div><div className="big">{h.summary.bought}</div></div>
              <div><div className="muted small">Sold</div><div className="big">{h.summary.sold}</div></div>
              <div><div className="muted small">Price now</div><div className="big">{scroll.price ? mesos(scroll.price.typical) : '—'}</div></div>
              {profit !== 0 && (
                <div>
                  <div className="muted small">Profit (sold alone)</div>
                  <div className={`big ${profit >= 0 ? 'pos' : 'neg'}`}>{profit >= 0 ? '+' : ''}{mesos(profit)}</div>
                </div>
              )}
            </div>
            <table className="table">
              <thead>
                <tr>
                  <th>When</th>
                  <th></th>
                  <th className="n">Qty</th>
                  <th className="n">Each</th>
                  <th></th>
                  <th className="n">Profit</th>
                </tr>
              </thead>
              <tbody>
                {h.events.map((e, i) => <Row key={i} e={e} />)}
              </tbody>
            </table>
          </>
        )}
      </div>
    </div>
  );
}
