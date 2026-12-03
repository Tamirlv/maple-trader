# Maple Trader

A personal helper for flipping scrolls in MapleStory Classic.

- **Trade:** add the scrolls a seller offers with − / +, type their price, and see the total market value, your profit and a 🟢 GOOD DEAL / 🔴 TOO EXPENSIVE verdict against your target % (default 70%).
- **My Items:** scrolls from finished trades, with what you paid and what they're worth now.
- **New Sale:** record what you sold and for how much. Profit uses your average cost.
- **Sales:** spent, earned and profit for the last 7 days and all time.
- **Settings:** target %, the scroll name → success % mapping (Lesser 100%, Intermediate 60%, Greater 10%), and prices set by hand.

## Run

```bash
npm install
npm run dev      # server on :3001, app on http://localhost:5173
npm test         # tests (never touch the real sites)
```

Your data is saved in `server/data/db.json`, which is never committed. Back it up if you care about your history.

## Prices

Prices come from **[NiaDB (MeowDB)](https://meowdb.com/msclassic/free-market)**: the median of the last 24 hours of Free Market prices, with the day's typical low–high range. Every NiaDB price in the app is tagged **NiaDB** and links to that item's page in the [NiaDB item database](https://meowdb.com/msclassic/item-db). Thanks to NiaDB for the data.

When NiaDB has no data for an item, or NiaDB is off, the app uses the daily median from [maplestory-classic.com](https://maplestory-classic.com/market).

Prices are read only when you press **Refresh** (items you hold, star or have in the current trade) or **Load all prices** (every scroll and throwing star), or when you add an item to a trade.

### Using NiaDB politely

The app follows the [NiaDB reuse policy](https://meowdb.com/reuse):

- It sends nothing to NiaDB until NiaDB approves the app (`MEOWDB_APPROVED=1`).
- One request at a time, at most one every 10 seconds, and only three API endpoints: `search`, `item-market-summary` and `item-price-public`.
- The User-Agent names the app and a contact: `maple-trader/1.0 (<contact>)`. The contact comes from `MEOWDB_CONTACT` and is never stored or logged.
- On a 403, 429 or server error it stops asking NiaDB for an hour and uses maplestory-classic.com meanwhile.
- No cache-busting, no scraping of HTML pages, and the data stays in your own app.

```powershell
$env:MEOWDB_CONTACT = "you@example.com"
$env:MEOWDB_APPROVED = "1"   # only after NiaDB has approved the app
npm run dev
```
