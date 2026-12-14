# CLAUDE.md

Vlastní webová administrace + API server + webový klient pro RustDesk. Funkčně odpovídá lejianwen/rustdesk-api + rustdesk-api-web (uživatel jim nevěří – „čínský kód“), ale kód je vlastní; vzhled je vlastní (z první verze tohoto projektu). Uživatel nekóduje, komunikuje česky. ID/relay server = oficiální `rustdesk/rustdesk-server` (hbbs/hbbr).

## Struktura
- `src/core.js` – veškerá datová logika a oprávnění (`ops`), sdílí ji prohlížeč (demo) i server. DB v2: users, groups (skupiny uživatelů, `shared` = členové vidí zařízení navzájem), deviceGroups, books (`personal` = jeden osobní na uživatele, `shares` [{kind user|group, id, rule 1 čtení/2 úpravy/3 plná správa}]), devices, tokens, loginLogs, connLogs, fileLogs, shareLinks, oauth, settings. `migrateDb` převádí starší data. Pomocníci pro klientské API (contactToClient, auditConn, applyPresets…).
- `src/store.js` – `/admin-api/ping` odpoví → server, jinak demo v localStorage (`rdadmin.demo.db.v2`, seed admin/admin, jana/jana).
- `src/app.js`, `src/style.css`, `src/index.html` – administrace (vanilla JS, hash routing, česky).
- `src/webclient/` – webový klient: `proto.js` (vlastní protobuf podle schémat), `session.js` (spojení přes hbbs/hbbr, šifrování, WebCodecs), `main.js` (UI), `sha256.js`. Bundluje esbuild do `dist/assets/webclient.js`, stránka `dist/webclient/index.html`.
- `server/server.mjs` – Node http server bez runtime závislostí: statika z `dist/`, `/admin-api/<op>` (POST `{args}` → `ops[op]`), RustDesk API `/api/*`, OAuth callback, WebSocket most `/ws/id` → HBBS_WS, `/ws/relay` → HBBR_WS. `server/oauth.mjs` – GitHub/Google/OIDC (PKCE, discovery).
- `build.mjs` – kopie do `dist/` + esbuild; index.html také do `login/`, `platform/`, `features/copilot/`, `lejianwen/rustdesk-api/` (cesty kontrolované Craft Anything).
- `test/server.test.mjs` – end-to-end test serveru (`npm test`).

## Stack
Node 20+ (ESM). Runtime server bez npm závislostí; prohlížeč: tweetnacl, fzstd (bundlované); build: esbuild. Data `data/data.json` (atomický zápis, denní zálohy 7 dní). Hesla scrypt. Docker: 2-stage build, compose v `network_mode: host`.

## Repo
ssh://git@gitlab.mservers.cz:9022/mservers/my-docker-projects/rustdesk-api.git (větev `main`). `dist/`, `data/`, `.shots/` jsou v .gitignore.

## Protokol RustDesk – ověřené záludnosti
- Akce adresáře (`/api/ab/peer/add` …) a **audity** musí vracet **HTTP 200 s prázdným tělem**. Na audit s neprázdným tělem aplikace opakuje (10 s, 30 s) a další audity čekají ve frontě → záznamy chodily pozdě/bez jména. Audity mají `nonce` → server deduplikuje 5 min.
- Audit připojení: `new` (ip, conn_id) → po přihlášení post bez action s `peer: [id, name]`, `type` → `close`. Heartbeat posílá `conns` jen při aktivních spojeních (každé 3 s); odpověď `{disconnect: [conn_id]}` spojení ukončí (zobrazí „Closed manually by web console“).
- `/api/login` chyby jako HTTP 200 `{error}`; `/api/sysinfo` vrací text `SYSINFO_UPDATED`/`ID_NOT_FOUND`; heartbeat `{sysinfo: true}` vyžádá nové sysinfo.
- Osobní adresář posílá aplikaci `hash` (ne heslo), sdílený `password`. Barvy štítků ARGB int.
- Webový klient: hbbs u WebSocketu vždy vynutí relay. Rámec = jedna WS zpráva. Šifrování: box (klíč relace) + secretbox s nonce = LE čítač (zvlášť odesílání/příjem). Přihlášení sha256(sha256(heslo+salt)+challenge); uložený „hash“ = sha256(heslo+salt) v base64.
- WebCodecs jen v zabezpečeném kontextu (HTTPS/localhost); crypto.subtle na http chybí → vlastní sha256.
- CSS: globální `[hidden]{display:none !important}` (jinak `display:flex` přebije atribut hidden).
- Protobuf dekodér: přeskakovat pole s nečekaným wire typem; pozor na `pos += varint()` (pořadí vyhodnocení).

## Jazyky (src/i18n.js, src/i18n-dict.js)
- Stránky se píšou česky; pro en/de/pl/es MutationObserver přeloží textové uzly a atributy title/placeholder/aria-label podle slovníku klíčovaného českým textem (`{0}` = proměnná část, zachycené části se překládají rekurzivně; fallback dělí na ` · `, ` – `, `: `). confirm/alert jsou obalené. Jazyk v localStorage `rd.lang`.
- Věty s HTML uvnitř (`<strong>`, `<code>`) psát přes `t('… {0} …', html)`, jinak se rozpadnou na úlomky a v němčině mají špatný slovosled. Nový český text = přidat do slovníku (všechny 4 jazyky). Prvky s `.no-i18n`, `.mono`, `code`, `textarea` se nepřekládají.

## Převod z lejianwen (server/import-lejianwen.mjs)
- Čte SQLite přes `node:sqlite` (Node ≥ 22.13, jinak chyba s vysvětlením); upload `/admin-api/importLejianwen` (raw tělo, jen správce, záloha `backups/pred-prevodem-*.json`). Hesla bcrypt (`server/bcrypt.mjs`, čisté JS) a md5(heslo+"rustdesk-api") se ověří a po přihlášení přepíšou na scrypt (`hasher.needsRehash`). Opakovaný převod nic nezdvojí (importKey u záznamů, sloučení podle jména). Test `test/import.test.mjs`.

## Dvoufázové ověření (OTP)
- TOTP (RFC 6238, SHA-1, 6 číslic, 30 s) čistě v JS v `core.js` (sha1, hmacSha1, base32), okno ±1 krok, ochrana proti opakování přes `u.totpLastStep`. Pole `u.totpSecret`, `u.totpPending` (při nastavení). Ops: otpSetup / otpEnable / otpDisable / otpReset (správce).
- `login(..., otp)`: bez kódu → 401 s `needOtp` (nepočítá se jako špatný pokus), špatný kód → `needOtp + badOtp` (počítá se). Server přidá `needOtp` do JSON chyby, frontend pak ukáže pole na kód.
- Aplikace RustDesk (Flutter `login.dart`): první `/api/login` musí vrátit `{type:'email_check', tfa_type:'tfa_check', secret, user:{name}}` – nahoře jiný `type` než `access_token`/`email_check` = v aplikaci „Failed, bad response from server“ (tak to dřív s `type:'tfa_check'` padalo). Aplikace pak pošle `{type:'email_code', tfaCode, verificationCode, secret, username}` bez hesla → `tfaPending` mapa (5 min, jednorázově). Vše HTTP 200, chyby jako `{error}`.
- Přihlášená aplikace 1.5.x dělá s hbbs zabezpečený handshake (TCP 21116); open-source hbbs bez opravy neodpoví → „Failed to secure tcp: deadline has elapsed“ (rustdesk#17081, rustdesk-server PR #706/#744/#745). To je hbbs, ne naše API → `hbbs/Dockerfile` sestaví hbbs z rustdesk-server (master připnutý na commit) + PR #706 (připnutý commit, při změně PR build schválně spadne). hbbs musí mít podpisový klíč (výchozí `-k -` / `_` ho má; libovolný jiný text jako klíč = výměna se vypne). hbbr zůstává oficiální image. Až bude oprava ve vydání, vrátit `image: rustdesk/rustdesk-server`. Ověřeno uživatelem na produkci (12/2026): přihlášení aplikace s OTP i připojení přihlášené aplikace 1.5.x fungují. První build hbbs trvá několik minut (kompilace Rustu, výpis plný `warning` z hbb_common je normální).
- QR kód: `src/vendor/qr.js` (qrcode-generator) → esbuild → `dist/assets/qr.js`, app.js ho načítá dynamicky.

- Záchranné příkazy `server/cli.mjs` (users, otp-off, password, admin, unlock; logika v `server/cli-commands.mjs`): běží-li server, jdou přes `POST /cli-api/<příkaz>` s hlavičkou `X-Cli-Key` = obsah `data/.cli-key` (náhodný při každém startu, 0600) – jinak by server změnu v data.json přepsal. Když server neběží, CLI upraví data.json přímo. V Dockeru `docker compose exec admin node server/cli.mjs …`.

## Vzhled
- Světlý/tmavý režim: `html[data-theme]`, `theme-boot.js` (klasický skript v `<head>`, bez bílého probliknutí) + `theme.js` (tlačítko). localStorage `rd.theme`, bez volby podle systému. Tmavé barvy = blok na konci style.css (proměnné + přebití napevno zadaných barev). Nová barva napevno → doplnit i tmavou variantu. QR kód má vždy bílé pozadí.

## Záloha a obnova, nastavení
- `data/backups/`: `data-YYYY-MM-DD.json` (auto, 7 dní), `rucni-*`, `pred-obnovou-*`, `pred-prevodem-*`. Ops backupList/Now/Download/Delete/Restore + `restoreUpload` (raw tělo, routováno před readBody). Obnova nahradí db na místě, záloha bez aktivního správce se odmítne. Jméno souboru validuje `/^[\w.-]+\.json$/`.
- „Server a připojení“ má pro správce záložky (connection / backup / import); záložky se vkládají na značku `<!--tabs-->` za page-head. `#/import` přesměruje na `#/server?tab=import`.

## Nasazení, README
- `deploy/`: nginx.conf, docker-compose.traefik.yml, docker-compose.nginx-proxy.yml (+ nginx-proxy-uploads.conf), kubernetes.yaml. Admin v bridge síti proxy → hbbs WS přes `host.docker.internal` (extra_hosts host-gateway).
- README: `README.md` anglicky (výchozí), `README.cs/de/pl/es.md`. Obrázky `docs/img/*.png` – fotí se v demo režimu (puppeteer blokuje `/admin-api/`), jazyk en, ukázková data.

## Klávesnice na obrazovce (src/webclient/keyboard.js)
- Panel pod obrazem: pruh zkratek + celá klávesnice (hlavní blok v gridu 60 sloupců = 15 jednotek × 4, navigační blok, numerická). Rozložení CZ/EN jen určuje, jaké znaky se píšou: obyčejné znaky jdou jako text (`typeText`), takže nezáleží na rozložení druhé strany; s Ctrl/Alt/Win jako `chr` + modifikátory (u české řady čísel se posílá číslice). Modifikátory: 1. ťuk = jen pro další klávesu, 2. = zamknout, 3. = vypnout. Stav modifikátorů jsou čísla 0/1/2 – při porovnání s booleanem `!!`. Volby v localStorage `rd.wc.keyboard`.

## Ostatní záludnosti
- Formuláře odesílat přes `once(form, handler)` (app.js i webclient/main.js): dvojí odeslání (dvojklik, Enter + klik) dřív změnilo heslo a druhý požadavek pak hlásil „Současné heslo nesouhlasí“; u OTP by druhý pokus spálil kód.
- Sticky levé menu: `body { overflow-x: hidden }` dělá z body scroll kontejner a `position: sticky` přestane fungovat → na html `overflow-x: hidden`, na body `overflow-x: clip`, `.side { align-self: start }`.
- Kurzor ve webovém klientovi: po připojení pošle druhá strana dávku všech uložených `cursor_data` – nesmí se zobrazit poslední z nich (zasekl se kurzor „roztahování“). Dávka jen plní cache, aktuální tvar určí `cursor_id`. ID kurzorů jsou uint64 → čte se přesně (BigInt).
- Konfigurační řetězec (Server a připojení) = base64url(JSON {host, relay, api, key}) pozpátku – formát importu/exportu v RustDesku.
- Připojení „Požádat o přijetí“ = LoginRequest bez hesla (druhá strana ukáže dotaz); heslo lze poslat dodatečně na tomtéž spojení.
- Ochrana přihlášení: 10 špatných hesel z IP → 5 min blokace (jen v paměti). Za proxy `TRUST_PROXY=1`, jinak ne (hlavička jde podvrhnout).
- `DEBUG_API=1` vypisuje požadavky aplikací (hesla maskovaná) – takto se ladily audity.
- Živý test (mimo repo, jen dočasně): hbbs/hbbr + kontejner Ubuntu s Xvfb a RustDesk 1.5.5 + puppeteer proti webovému klientovi. Ověřeno: připojení, obraz (AV1), psaní, uložené heslo, sdílený odkaz, audit se jménem, vzdálené odpojení.
- Neimplementováno z originálu: LDAP, captcha (místo ní blokace IP), příkazy pro hbbs.
