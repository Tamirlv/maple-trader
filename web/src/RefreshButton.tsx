import { useEffect, useRef, useState } from 'react';
import { api, type RefreshStatus } from './api';
import { ago } from './format';

/** Other screens ask for "Load all prices" by dispatching this window event. */
export const LOAD_ALL_EVENT = 'maple:load-all-prices';

function until(iso: string, now: Date): string {
  const min = Math.max(1, Math.ceil((Date.parse(iso) - now.getTime()) / 60_000));
  return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} m` : `${min} min`;
}

/**
 * Top-bar price controls: quick 🔄 Refresh and 📥 Load all prices.
 * Polls progress while either runs and tells the parent when prices changed.
 */
export function RefreshButton({ onUpdated, onOffline }: { onUpdated: () => void; onOffline: (e: unknown) => void }) {
  const [status, setStatus] = useState<RefreshStatus | null>(null);
  const [now, setNow] = useState(new Date());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const wasFull = useRef(false);

  const load = () =>
    api.refreshStatus().then((s) => {
      // A full load just ended: say what it found.
      if (wasFull.current && !s.running) {
        if (s.fullSummary && s.fullRemaining === 0 && !s.stoppedReason) {
          const { withSales, noSales } = s.fullSummary;
          setNotice(`✅ Loaded ${withSales + noSales} prices · ${withSales} with sales, ${noSales} never sold`);
        } else if (s.fullRemaining > 0 && !s.stoppedReason) {
          setNotice(`Stopped. Prices loaded so far are kept · ${s.fullRemaining} left`);
        }
      }
      wasFull.current = s.running && s.mode === 'full';
      setStatus(s);
      return s;
    }, onOffline);

  useEffect(() => {
    load();
    const t = setInterval(() => setNow(new Date()), 15_000);
    const onLoadAll = () => startFull();
    window.addEventListener(LOAD_ALL_EVENT, onLoadAll);
    return () => {
      clearInterval(t);
      window.removeEventListener(LOAD_ALL_EVENT, onLoadAll);
    };
  }, []);

  // Poll every second while anything runs; prices appear live.
  useEffect(() => {
    if (!status?.running) return;
    const t = setInterval(async () => {
      const s = await load();
      onUpdated();
      if (s && !s.running) setNow(new Date());
    }, 1000);
    return () => clearInterval(t);
  }, [status?.running]);

  // Re-check when the quick-refresh cooldown ends.
  useEffect(() => {
    if (!status?.cooldownEndsAt) return;
    const t = setTimeout(load, Math.max(0, Date.parse(status.cooldownEndsAt) - Date.now()) + 500);
    return () => clearTimeout(t);
  }, [status?.cooldownEndsAt]);

  async function start(call: () => Promise<unknown>) {
    setError(null);
    setNotice(null);
    try {
      await call();
    } catch (e) {
      setError((e as Error).message);
    }
    await load();
    onUpdated();
  }
  const startFull = () => start(api.startFullLoad);

  const blocked = !!status?.blockedUntil && Date.parse(status.blockedUntil) > now.getTime();
  const coolingDown = !!status?.cooldownEndsAt && Date.parse(status.cooldownEndsAt) > now.getTime();
  const running = !!status?.running;
  const fullRunning = running && status?.mode === 'full';
  const quickLabel =
    running && status?.mode === 'quick'
      ? `Refreshing… ${status.done}/${status.total}`
      : `🔄 Refresh · ${status?.lastRefreshAt ? `updated ${ago(status.lastRefreshAt, now)}` : 'never updated'}`;

  let fullLabel = '📥 Load all prices';
  const waitingForUpdate = !!status?.fullNextAt && Date.parse(status.fullNextAt) > now.getTime() && status.fullRemaining === 0;
  const fullDisabled = !status || running || blocked || waitingForUpdate;
  if (status && !running) {
    if (blocked && status.blockedUntil) fullLabel = `⏸ Paused · try again in ${until(status.blockedUntil, now)}`;
    else if (status.fullRemaining > 0) fullLabel = `📥 Finish loading (${status.fullRemaining} left)`;
    else if (status.fullNextAt && Date.parse(status.fullNextAt) > now.getTime()) fullLabel = `📥 All prices loaded · next in ${until(status.fullNextAt, now)}`;
    else if (status.fullCompletedAt) fullLabel = `📥 Load all prices · last ${ago(status.fullCompletedAt, now)}`;
  }

  const message = error ?? (!running ? status?.stoppedReason : null) ?? null;

  return (
    <div className="refresh">
      <div className="refresh-buttons">
        <button onClick={() => start(api.startRefresh)} disabled={!status || running || coolingDown || blocked} title={coolingDown ? 'Wait a few seconds between refreshes' : 'Update your items, starred scrolls and the scrolls in your current trade'}>
          {quickLabel}
        </button>
        {fullRunning && status ? (
          <span className="progress">
            <span className="progress-text">
              📥 Loading prices… {status.done}/{status.total} · ~{Math.max(1, Math.ceil(((status.total - status.done) * 20) / 60))} min left
            </span>
            <span className="progress-bar">
              <span style={{ width: `${Math.round((status.done / Math.max(1, status.total)) * 100)}%` }} />
            </span>
            <button className="tiny secondary" onClick={() => api.stopRefresh().then(load, onOffline)}>Stop</button>
          </span>
        ) : (
          <button onClick={startFull} disabled={fullDisabled} title="Read every scroll and star price from NiaDB (MeowDB), one request every 10 seconds (about an hour; maplestory-classic.com when NiaDB is off). Can run any time.">
            {fullLabel}
          </button>
        )}
      </div>
      {message && <div className="refresh-msg">{message}</div>}
      {!message && !running && status?.note && <div className="refresh-msg">{status.note}</div>}
      {notice && !message && (
        <div className="refresh-notice" onClick={() => setNotice(null)}>
          {notice}
        </div>
      )}
    </div>
  );
}
