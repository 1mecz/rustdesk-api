# CLAUDE.md

Vlastní webová administrace + API server pro RustDesk (náhrada za lejianwen/rustdesk-api, napsaná od nuly bez čtení jeho kódu). Uživatel (nekóduje) chtěl vlastní server s webovou správou kontaktů a adresářů.

## Struktura
- `src/core.js` – veškerá datová logika a oprávnění; sdílí ji prohlížeč (demo) i server. Převody na formát adresáře aplikace RustDesk (`bookToClient` / `bookFromClient`, barvy štítků jako ARGB int).
- `src/store.js` – volí backend: `/admin-api/ping` odpoví → server, jinak demo v localStorage (seed admin/admin, jana/jana).
- `src/app.js`, `src/style.css`, `src/index.html` – UI (vanilla JS, hash routing `#/books` atd., česky). `/login` je zvláštní cesta.
- `server/server.mjs` – Node http server bez závislostí: statika z `dist/`, `/admin-api/<op>` (POST `{args}` → `ops[op]`), RustDesk klientské API `/api/*`.
- `build.mjs` – kopíruje do `dist/` (assety v `dist/assets/`); index.html také do `login/`, `platform/`, `features/copilot/`, `lejianwen/rustdesk-api/` (cesty kontrolované Craft Anything).
- `test/server.test.mjs` – end-to-end test serveru (`npm test`).

## Repo
ssh://git@gitlab.mservers.cz:9022/mservers/my-docker-projects/rustdesk-api.git (větev `main`). `dist/`, `data/`, `.shots/` jsou v .gitignore.

## Stack
Node 18+ (ESM), žádné npm závislosti. Data: `data/data.json` (atomický zápis). Hesla scrypt. Tokeny v DB.

## Záludnosti
- Klientské API implementuje jen **legacy adresář** (`POST /api/ab/get`, `POST /api/ab`); `/api/ab/*` vrací 404, aby nové verze aplikace přešly na legacy režim. S reálným klientem zatím neověřeno.
- `/api/login` vrací chyby jako HTTP 200 s `{error}` (klient čte klíč `error`). `/api/sysinfo` vrací text `SYSINFO_UPDATED`.
- Každý uživatel má v aplikaci jen jeden adresář (`synced: true`); ostatní adresáře jsou jen v administraci. Poznámky u kontaktů se při synchronizaci z aplikace zachovají.
- Ochrana přihlášení: 10 špatných hesel z jedné IP → 5 min blokace (HTTP 429), jen v paměti. Za reverzní proxy nastavit `TRUST_PROXY=1` (pak se čte X-Forwarded-For); bez proxy to nezapínat, hlavička jde podvrhnout.
- Docker obraz ověřen: `docker compose build admin` + spuštění odpovídá na `/admin-api/ping` a `/api/login`.
- ID/relay server = oficiální `rustdesk/rustdesk-server` (hbbs/hbbr) v `docker-compose.yml`.
