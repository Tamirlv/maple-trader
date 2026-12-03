import { Fragment, useEffect, useState } from 'react';
import { api, type History, type Scroll, type Totals } from './api';
import { mesos } from './format';

const signed = (n: number) => `${n >= 0 ? '+' : ''}${mesos(n)}`;

function TotalsCard({ title, t }: { title: string; t: Totals }) {
  return (
    <div className="summary card">
      <div className="muted">{title}</div>
      <div>
        <div className="muted small">Spent</div>
        <div className="big">{mesos(t.spent)}</div>
      </div>
      <div>
        <div className="muted small">Earned</div>
        <div className="big">{mesos(t.earned)}</div>
      </div>
      <div>
        <div className="muted small">Profit</div>
        <div className={`big ${t.profit >= 0 ? 'pos' : 'neg'}`}>{signed(t.profit)}</div>
      </div>
    </div>
  );
}

/** "Today", "Yesterday", or "Mon 9 Nov" for the day headers. */
function dayLabel(key: string, now: Date): string {
  const d = new Date(`${key}T12:00:00`);
  const today = now.toLocaleDateString('en-CA');
  const yesterday = new Date(now.getTime() - 86_400_000).toLocaleDateString('en-CA');
  if (key === today) return 'Today';
  if (key === yesterday) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

export function HistoryScreen({ scrolls, onError }: { scrolls: Scroll[]; onError: (e: unknown) => void }) {
  const [h, setH] = useState<History | null>(null);
  useEffect(() => {
    api.history().then(setH, onError);
  }, []);
  if (!h) return <div className="muted pad">Loading…</div>;

  // A sale from several purchases has one line per purchase; show one per scroll.
  const merged = (lines: { scrollId: number; qty: number }[]) =>
    [...lines.reduce((m, l) => m.set(l.scrollId, (m.get(l.scrollId) ?? 0) + l.qty), new Map<number, number>())].map(([scrollId, qty]) => ({ scrollId, qty }));
  const name = (id: number) => scrolls.find((s) => s.id === id)?.displayName ?? `Scroll ${id}`;
  const rows = [
    ...h.trades.map((t) => ({
      at: t.doneAt!,
      kind: 'bought' as const,
      what: t.lines.map((l) => `${l.qty}× ${name(l.scrollId)}`).join(', '),
      amount: -(t.askingPrice ?? 0),
      profit: null as number | null,
    })),
    ...h.sales.map((s) => ({
      at: s.createdAt,
      kind: 'sold' as const,
      what: merged(s.lines).map((l) => `${l.qty}× ${name(l.scrollId)}`).join(', '),
      amount: s.salePrice,
      profit: s.profit,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  // Group by local day, newest first, with that day's totals in the header.
  const now = new Date();
  const days: { key: string; rows: typeof rows }[] = [];
  for (const r of rows) {
    const key = new Date(r.at).toLocaleDateString('en-CA');
    if (days.at(-1)?.key !== key) days.push({ key, rows: [] });
    days.at(-1)!.rows.push(r);
  }

  return (
    <>
      <TotalsCard title="Last 7 days" t={h.totals.last7Days} />
      <TotalsCard title="All time" t={h.totals.allTime} />
      {rows.length === 0 ? (
        <div className="card empty">No trades or sales yet. Finish a trade or save a sale and it shows up here.</div>
      ) : (
        <table className="table card">
          <thead>
            <tr>
              <th>Time</th>
              <th></th>
              <th>Scrolls</th>
              <th className="n">Mesos</th>
              <th className="n">Profit</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) => {
              const spent = d.rows.filter((r) => r.kind === 'bought').reduce((s, r) => s - r.amount, 0);
              const earned = d.rows.filter((r) => r.kind === 'sold').reduce((s, r) => s + r.amount, 0);
              const profit = d.rows.reduce((s, r) => s + (r.profit ?? 0), 0);
              return (
                <Fragment key={d.key}>
                  <tr className="day">
                    <td colSpan={3}>
                      <b>{dayLabel(d.key, now)}</b>
                      <span className="muted small">
                        {' '}
                        · bought {mesos(spent)} · sold {mesos(earned)}
                      </span>
                    </td>
                    <td></td>
                    <td className={`n ${profit >= 0 ? 'pos' : 'neg'}`}>
                      <b>{signed(profit)}</b>
                    </td>
                  </tr>
                  {d.rows.map((r, i) => (
                    <tr key={i}>
                      <td className="muted small">{new Date(r.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</td>
                      <td>
                        <span className={`kind ${r.kind}`}>{r.kind === 'sold' ? 'Sold' : 'Bought'}</span>
                      </td>
                      <td>{r.what}</td>
                      <td className={`n ${r.amount >= 0 ? 'pos' : 'neg'}`}>{signed(r.amount)}</td>
                      <td className={`n ${r.profit === null ? 'muted' : r.profit >= 0 ? 'pos' : 'neg'}`}>{r.profit === null ? '' : signed(r.profit)}</td>
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}
