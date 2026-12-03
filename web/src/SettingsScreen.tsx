import { matchesSearch } from './search';
import { useState } from 'react';
import { api, type Label, type Scroll, type Settings, type TargetTier } from './api';
import { Badge } from './Badge';
import { PriceCell } from './PriceCell';
import { mesos, parseMesos } from './format';

const LABELS: Label[] = ['10%', '60%', '100%', 'Chaos'];
const SUFFIXES = ['Lesser', 'Intermediate', 'Greater', 'Chaos'];

const DEFAULT_TIERS: TargetTier[] = [
  { from: 0, pct: 70 },
  { from: 50_000, pct: 75 },
  { from: 200_000, pct: 80 },
  { from: 500_000, pct: 85 },
  { from: 1_000_000, pct: 90 },
];

type Row = { from: string; pct: string };
const toRows = (tiers: TargetTier[]): Row[] =>
  [...tiers].sort((a, b) => a.from - b.from).map((t) => ({ from: mesos(t.from), pct: String(t.pct) }));

/** Rows -> levels sorted by value, or an error message. The first row always starts at 0. */
function readRows(rows: Row[]): TargetTier[] | string {
  const tiers: TargetTier[] = [];
  for (const [i, r] of rows.entries()) {
    const from = i === 0 ? 0 : parseMesos(r.from);
    const pct = Number(r.pct);
    if (from === null || (i > 0 && from <= 0)) return `Level ${i + 1}: enter a trade value, like 200k`;
    if (!r.pct.trim() || !Number.isFinite(pct) || pct < 1 || pct > 100) return `Level ${i + 1}: the % must be 1 to 100`;
    tiers.push({ from, pct });
  }
  tiers.sort((a, b) => a.from - b.from);
  if (tiers.some((t, i) => i > 0 && t.from === tiers[i - 1].from)) return 'Two levels start at the same value';
  return tiers;
}

interface Props {
  settings: Settings;
  scrolls: Scroll[];
  onSaved: () => Promise<void>;
  onError: (e: unknown) => void;
}

export function SettingsScreen({ settings, scrolls, onSaved, onError }: Props) {
  const [rows, setRows] = useState<Row[]>(() => toRows(settings.targetTiers));
  const [search, setSearch] = useState('');
  const [manual, setManual] = useState<Record<number, string>>({});
  const [note, setNote] = useState<string | null>(null);

  async function save(body: Parameters<typeof api.saveSettings>[0], what: string): Promise<boolean> {
    try {
      await api.saveSettings(body);
      await onSaved();
      setNote(`✅ Saved ${what}`);
      return true;
    } catch (e) {
      onError(e);
      return false;
    }
  }

  async function setPrice(s: Scroll) {
    const value = parseMesos(manual[s.id] ?? '');
    if (!value) return;
    try {
      await api.patchScroll(s.id, { manualPrice: value });
      setManual({ ...manual, [s.id]: '' });
      await onSaved();
      setNote(`✅ Price set for ${s.displayName}`);
    } catch (e) {
      onError(e);
    }
  }

  const q = search.trim().toLowerCase();
  const found = q ? scrolls.filter((s) => matchesSearch(s.displayName, q)).slice(0, 12) : [];

  const read = readRows(rows);
  const saved = [...settings.targetTiers].sort((a, b) => a.from - b.from);
  const changed = typeof read !== 'string' && JSON.stringify(read) !== JSON.stringify(saved);
  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function saveLevels() {
    if (typeof read === 'string') return;
    if (await save({ targetTiers: read }, 'levels')) setRows(toRows(read));
  }

  return (
    <>
      {note && <div className="banner good">{note}</div>}

      <div className="card">
        <h2>Most to pay</h2>
        <p className="muted small">
          The level is picked by the <b>whole trade's total value</b>. A trade is a good deal when the seller asks at most that % of the value.
        </p>
        <table className="table tiers">
          <thead>
            <tr>
              <th>Trade worth from</th>
              <th>Pay up to</th>
              <th>Example</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const from = i === 0 ? 0 : parseMesos(r.from);
              const pct = Number(r.pct);
              const okFrom = from !== null && (i === 0 || from > 0);
              const okPct = r.pct.trim() !== '' && Number.isFinite(pct) && pct >= 1 && pct <= 100;
              const example = i === 0 ? 20_000 : from;
              return (
                <tr key={i}>
                  <td>
                    {i === 0 ? (
                      <span className="muted">0 (any trade)</span>
                    ) : (
                      <input className={`asking ${okFrom ? '' : 'invalid'}`} value={r.from} placeholder="e.g. 200k" onChange={(e) => setRow(i, { from: e.target.value })} />
                    )}
                  </td>
                  <td>
                    <span className="row">
                      <input className={`pct ${okPct ? '' : 'invalid'}`} value={r.pct} onChange={(e) => setRow(i, { pct: e.target.value })} /> %
                    </span>
                  </td>
                  <td className="muted small">
                    {okFrom && okPct && example ? `${mesos(example)} trade → offer up to ${mesos(Math.round((example * pct) / 100))}` : ''}
                  </td>
                  <td className="n">
                    {i > 0 && (
                      <button className="secondary tiny" title="Remove this level" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                        ✕
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="row tier-actions">
          <button className="secondary" onClick={() => setRows([...rows, { from: '', pct: rows.at(-1)?.pct ?? '90' }])} disabled={rows.length >= 20}>
            + Add level
          </button>
          <button className="secondary" onClick={() => setRows(toRows(DEFAULT_TIERS))}>
            Reset to default
          </button>
          {typeof read === 'string' && <span className="neg small">{read}</span>}
          <button className="push" disabled={!changed} onClick={saveLevels}>
            Save
          </button>
        </div>
      </div>

      <div className="card">
        <h2>mesos.watch name → success %</h2>
        <table className="table">
          <tbody>
            {SUFFIXES.map((suffix) => (
              <tr key={suffix}>
                <td>{suffix}</td>
                <td>
                  <select
                    value={settings.labelMap[suffix] ?? ''}
                    onChange={(e) => save({ labelMap: { ...settings.labelMap, [suffix]: e.target.value as Label } }, 'names')}
                  >
                    {LABELS.map((l) => (
                      <option key={l} value={l}>{l}</option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Set a price by hand</h2>
        <p className="muted small">Used until the next successful refresh of that scroll.</p>
        <input className="search" placeholder="Find a scroll…" value={search} onChange={(e) => setSearch(e.target.value)} />
        {found.map((s) => (
          <div key={s.id} className="item manual">
            <Badge label={s.label} />
            <span className="name">{s.displayName}</span>
            <PriceCell scroll={s} now={new Date()} />
            <span className="row">
              <input
                className="asking"
                placeholder="price"
                value={manual[s.id] ?? ''}
                onChange={(e) => setManual({ ...manual, [s.id]: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && setPrice(s)}
              />
              <button onClick={() => setPrice(s)} disabled={!parseMesos(manual[s.id] ?? '')}>Set</button>
            </span>
          </div>
        ))}
      </div>
    </>
  );
}
