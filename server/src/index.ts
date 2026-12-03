import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './store.js';
import { createMarketClient } from './marketClient.js';
import { createMeowClient } from './meowClient.js';
import { createRefreshService } from './refreshService.js';
import { createApp } from './app.js';

const dataFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'db.json');
const store = new Store(dataFile);
const now = () => new Date();
// MeowDB requires a contact in every request. It is read from the environment and never logged.
const contact = process.env.MEOWDB_CONTACT?.trim();
// NiaDB's reuse policy: no API requests before they approve the app. Set MEOWDB_APPROVED=1 once they say yes.
const approved = process.env.MEOWDB_APPROVED === '1';
const refresh = createRefreshService(
  store,
  { market: createMarketClient(), meow: createMeowClient({ contact, approved }) },
  now,
);

const PORT = 3001;
createApp({ store, refresh, now }).listen(PORT, () => {
  console.log(`maple-trader server on http://localhost:${PORT} (data: ${dataFile})`);
  if (!approved) console.log('MeowDB prices: off (waiting for NiaDB permission; set MEOWDB_APPROVED=1 when approved)');
  else console.log(contact ? 'MeowDB prices: on' : 'MeowDB prices: off (set MEOWDB_CONTACT)');
});
