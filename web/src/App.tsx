import { useCallback, useEffect, useState } from "react";
import { api, OfflineError, type Scroll, type Settings } from "./api";
import { RefreshButton } from "./RefreshButton";
import { TradeScreen } from "./TradeScreen";
import { ItemsScreen } from "./ItemsScreen";
import { SaleScreen } from "./SaleScreen";
import { AddItemsScreen } from "./AddItemsScreen";
import { HistoryScreen } from "./HistoryScreen";
import { SettingsScreen } from "./SettingsScreen";

type Tab = "trade" | "items" | "sales" | "settings";
const TABS: [Tab, string, string][] = [
  ["trade", "🤝", "Trade"],
  ["items", "🎒", "My Items"],
  ["sales", "💰", "Sales"],
  ["settings", "⚙️", "Settings"],
];

type ItemsView = "list" | "sale" | "add";

/** The page lives in the address (#items, #items/sale, #sales…), so a refresh stays on it. */
function readPage(): { tab: Tab; itemsView: ItemsView } {
  const [t, v] = window.location.hash.replace(/^#/, "").split("/");
  const tab = TABS.some(([id]) => id === t) ? (t as Tab) : "trade";
  const itemsView = tab === "items" && (v === "sale" || v === "add") ? v : "list";
  return { tab, itemsView };
}

export default function App() {
  const [tab, setTab] = useState<Tab>(() => readPage().tab);
  const [scrolls, setScrolls] = useState<Scroll[] | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [itemsView, setItemsView] = useState<ItemsView>(() => readPage().itemsView);

  useEffect(() => {
    const hash = `#${tab}${tab === "items" && itemsView !== "list" ? `/${itemsView}` : ""}`;
    if (window.location.hash !== hash) window.history.replaceState(null, "", hash);
  }, [tab, itemsView]);
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    document.documentElement.dataset.theme === "light" ? "light" : "dark",
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("theme", theme);
    } catch {
      /* remembering is optional */
    }
  }, [theme]);

  const onError = useCallback((e: unknown) => {
    if (e instanceof OfflineError) setOffline(true);
    else setError((e as Error).message);
  }, []);

  const reloadScrolls = useCallback(async () => {
    try {
      setScrolls(await api.scrolls());
      setOffline(false);
    } catch (e) {
      onError(e);
    }
  }, [onError]);

  const reloadSettings = useCallback(async () => {
    try {
      setSettings(await api.settings());
    } catch (e) {
      onError(e);
    }
  }, [onError]);

  useEffect(() => {
    reloadScrolls();
    reloadSettings();
  }, []);

  // While offline, retry every 3 s so the app recovers on its own once the server is up.
  useEffect(() => {
    if (!offline) return;
    const t = setInterval(() => {
      reloadScrolls();
      reloadSettings();
    }, 3000);
    return () => clearInterval(t);
  }, [offline]);

  return (
    <>
      <header className="topbar">
        <span className="brand">🍁 Maple Trader</span>
        <nav className="tabs">
          {TABS.map(([id, icon, name]) => (
            <button
              key={id}
              className={tab === id ? "active" : ""}
              onClick={() => {
                setTab(id);
                setItemsView("list");
              }}
            >
              <span className="tab-icon" aria-hidden="true">
                {icon}
              </span>
              {name}
            </button>
          ))}
        </nav>
        <div className="top-right">
          <RefreshButton onUpdated={reloadScrolls} onOffline={onError} />
          <button
            className="theme-toggle"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            title={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            aria-label={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
          >
            {theme === "dark" ? "☀️" : "🌙"}
          </button>
        </div>
      </header>

      {offline && (
        <div className="banner bad">
          Can't reach the app's server. Start the app with{" "}
          <code>npm run dev</code>.
        </div>
      )}
      {error && (
        <div className="banner bad" onClick={() => setError(null)}>
          {error} <span className="muted">(click to dismiss)</span>
        </div>
      )}

      <main>
        {scrolls && settings ? (
          <>
            {tab === "trade" && (
              <TradeScreen
                scrolls={scrolls}
                targetTiers={settings.targetTiers}
                reloadScrolls={reloadScrolls}
                onError={onError}
              />
            )}
            {tab === "items" && itemsView === "list" && (
              <ItemsScreen
                scrolls={scrolls}
                onNewSale={() => setItemsView("sale")}
                onAddItems={() => setItemsView("add")}
                onError={onError}
              />
            )}
            {tab === "items" && itemsView === "add" && (
              <AddItemsScreen
                scrolls={scrolls}
                onDone={() => setItemsView("list")}
                onCancel={() => setItemsView("list")}
              />
            )}
            {tab === "items" && itemsView === "sale" && (
              <SaleScreen
                scrolls={scrolls}
                onCancel={() => setItemsView("list")}
                onError={onError}
              />
            )}
            {tab === "sales" && (
              <HistoryScreen scrolls={scrolls} onError={onError} />
            )}
            {tab === "settings" && (
              <SettingsScreen
                settings={settings}
                scrolls={scrolls}
                onSaved={async () => {
                  await reloadSettings();
                  await reloadScrolls();
                }}
                onError={onError}
              />
            )}
          </>
        ) : (
          !offline && <div className="muted pad">Loading…</div>
        )}
        <footer className="credit muted small">
          Prices from{' '}
          <a href="https://meowdb.com/msclassic/free-market" target="_blank" rel="noopener noreferrer">
            NiaDB (MeowDB)
          </a>
          , median of the last 24 hours; scrolls NiaDB doesn't have use{' '}
          <a href="https://maplestory-classic.com/market" target="_blank" rel="noreferrer">
            maplestory-classic.com
          </a>{' '}
          (updated once a day).
        </footer>
      </main>
    </>
  );
}
