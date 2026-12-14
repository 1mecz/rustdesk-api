# Vzdálená plocha – administrace, API server a webový klient pro RustDesk

[English](README.md) · **Čeština** · [Deutsch](README.de.md) · [Polski](README.pl.md) · [Español](README.es.md)

Vlastní server k oficiálnímu otevřenému RustDesk Serveru (`hbbs` / `hbbr`):

- **Webová administrace** – uživatelé a skupiny, **adresáře a kontakty** (štítky, hromadné úpravy, sdílení s lidmi a skupinami: čtení / úpravy / plná správa), **zařízení** a skupiny zařízení, **záznamy** (připojení, přenosy souborů, přihlášení) se vzdáleným odpojením, sdílené odkazy, přihlášení přes GitHub / Google / OIDC, **dvoufázové ověření (OTP)**, **záloha a obnova** a **převod z lejianwen/rustdesk-api**.
- **API pro aplikace RustDesk** – přihlášení (heslo, ověřovací kód, GitHub / Google / OIDC), osobní i sdílené adresáře, seznam zařízení a uživatelů, hlášení zařízení a záznamy připojení.
- **Webový klient** (`/webclient/`) – připojení k počítači přímo z prohlížeče: obraz, myš, klávesnice (i celá klávesnice na obrazovce s českým / anglickým rozložením a zkratkami na jedno kliknutí), schránka, zvuk, chat, výběr monitoru, Ctrl+Alt+Del, zamčení obrazovky, blokace vstupu, restart, uložená hesla a sdílené odkazy. Připojení **s heslem** nebo **žádostí o přijetí**.
- **Jazyky:** angličtina, čeština, němčina, polština, španělština (přepínač vlevo dole, nahoře ve webovém klientovi a na přihlašovací stránce; výchozí podle prohlížeče).
- **Světlý i tmavý vzhled** – podle nastavení systému; přepíná se tlačítkem s měsícem / sluncem vedle volby jazyka.

Vlastní kód i vzhled; funkcemi odpovídá lejianwen/rustdesk-api + rustdesk-api-web. Server nemá žádné npm závislosti za běhu.

| Přehled | Adresáře |
|---|---|
| ![Přehled](docs/img/overview.png) | ![Adresáře](docs/img/address-books.png) |
| **Zařízení** | **Záznamy** |
| ![Zařízení](docs/img/devices.png) | ![Záznamy](docs/img/logs.png) |
| **Server a připojení** (konfigurační řetězec) | **Záloha a obnova** |
| ![Server](docs/img/server.png) | ![Záloha](docs/img/backup.png) |
| **Dvoufázové ověření** | **Webový klient** |
| ![2FA](docs/img/2fa.png) | ![Webový klient](docs/img/webclient.png) |

(Snímky jsou z anglické verze s ukázkovými daty.)

## Rychlý start (Docker, doporučeno)

`docker-compose.yml` spustí **oficiální RustDesk Server** (`hbbs` = ID server, `hbbr` = relay) a tuto administraci, vše v síti hostitele.

`hbbs` se sestaví z oficiálních zdrojů s opravou „secure TCP“ ([rustdesk-server PR #706](https://github.com/rustdesk/rustdesk-server/pull/706)), viz `hbbs/Dockerfile`. Bez ní se aplikace RustDesk 1.5.x **přihlášená** k API nepřipojí nikam (`Failed to secure tcp: deadline has elapsed`). První sestavení trvá pár minut. Až bude oprava v oficiálním vydání, vraťte `image: rustdesk/rustdesk-server:latest`.

```bash
git clone <tento repozitář> rustdesk && cd rustdesk
docker compose up -d --build
docker compose logs admin             # heslo účtu admin z prvního spuštění
cat rustdesk-data/id_ed25519.pub      # veřejný klíč pro aplikace
```

Otevřete `http://vas-server:21114`, přihlaste se jako `admin` a vyplňte **Server a připojení → Upravit nastavení** (ID server, relay server, API server, klíč).

Firewall: TCP 21115–21117 a UDP 21116 (aplikace RustDesk) a port administrace (21114, nebo 443 za proxy). Porty 21118–21119 ven otevírat nemusíte.

## Nastavení aplikace RustDesk

Nejrychleji: v **Server a připojení** zkopírujte **konfigurační řetězec** a v aplikaci ho vložte (Nastavení → Síť → ID/Relay server → import ze schránky).

Ručně: Nastavení → Síť → ID server, Relay server, **API server** (`https://vase-domena` nebo `http://vas-server:21114`) a Klíč. Pak se v aplikaci přihlaste účtem z administrace.

## HTTPS / reverzní proxy (nutné pro webového klienta)

Obraz se v prohlížeči dekóduje jen na zabezpečené stránce (**HTTPS** nebo `localhost`). Za proxy nastavte administraci `TRUST_PROXY=1` a v administraci **API server** `https://vase-domena`. Proxy musí propouštět WebSockety (`/ws/id`, `/ws/relay`) a nahrávání do ~500 MB (převod / obnova).

| Varianta | Příklad |
|---|---|
| nginx na hostiteli | [`deploy/nginx.conf`](deploy/nginx.conf) |
| Traefik v Dockeru (Let's Encrypt) | [`deploy/docker-compose.traefik.yml`](deploy/docker-compose.traefik.yml) |
| nginx-proxy + acme-companion v Dockeru | [`deploy/docker-compose.nginx-proxy.yml`](deploy/docker-compose.nginx-proxy.yml) |
| Kubernetes (ingress-nginx + cert-manager) | [`deploy/kubernetes.yaml`](deploy/kubernetes.yaml) |
| Caddy | `rustdesk.example.cz { reverse_proxy 127.0.0.1:21114 }` |

U variant s proxy v Dockeru běží administrace v síti proxy a k `hbbs`/`hbbr` na hostiteli chodí přes `host.docker.internal` – pokud firewall (ufw) blokuje provoz z Docker sítí, povolte z nich porty 21118–21119.

## Dvoufázové ověření (OTP)

Každý si ho zapne v **Můj účet → Dvoufázové ověření**: naskenuje QR kód do Google Authenticator, Microsoft Authenticator, Aegis, 2FAS… a potvrdí prvním kódem. Pak administrace, webový klient i **aplikace RustDesk** chtějí kromě hesla i 6místný kód. Správce ho může uživateli vypnout (ztracený telefon) v Uživatelé tlačítkem se štítem. Přihlášení přes GitHub / Google / OIDC se řídí ověřením u poskytovatele.

### Zamkl jsem se? Záchranné příkazy

Spouští se na serveru (fungují, když administrace běží, i když je vypnutá):

```bash
docker compose exec admin node server/cli.mjs otp-off admin          # vypne OTP účtu "admin"
docker compose exec admin node server/cli.mjs password admin         # nové náhodné heslo (nebo: password admin MojeNoveHeslo)
docker compose exec admin node server/cli.mjs admin jana             # z "jana" udělá správce a odblokuje ji
docker compose exec admin node server/cli.mjs unlock                 # zruší 5minutovou blokaci po špatných heslech
docker compose exec admin node server/cli.mjs users                  # seznam účtů (správce, OTP, zablokovaní)
```

Bez Dockeru: `node server/cli.mjs …` ve složce projektu.

## Záloha a obnova

**Server a připojení → Záloha a obnova** (správce):

- **Stáhnout zálohu** – všechna data v jednom JSON souboru (i otisky hesel a klíče OTP) – uložte bezpečně.
- **Obnovit ze souboru** – nahradí všechna data; současný stav se předtím uloží do `data/backups/pred-obnovou-*.json`.
- **Zálohy na serveru** – automatické denní (drží se 7 dní), ruční a ty před převodem/obnovou; stáhnout, obnovit, smazat.

Klíče RustDesk Serveru (`rustdesk-data/`) v záloze nejsou – zálohujte je zvlášť.

## Převod z lejianwen/rustdesk-api

1. Ze starého serveru stáhněte `rustdeskapi.db` ze složky s daty (v Dockeru složka připojená jako `/app/data`, typicky `./data/rustdeskapi.db`).
2. V administraci: **Server a připojení → Převod ze starého serveru** → vyberte soubor → Převést. (Nebo `npm run import-lejianwen -- /cesta/k/rustdeskapi.db`.)
3. Klíče starého RustDesk Serveru (`id_ed25519`, `id_ed25519.pub`) zkopírujte do `rustdesk-data/` a `docker compose restart hbbs hbbr`.

Přenesou se uživatelé i s hesly, skupiny, adresáře, kontakty, štítky, sdílení, zařízení, přihlášené aplikace, poskytovatelé OAuth a záznamy. Data se přidají k současným, před převodem se uloží záloha a převod jde opakovat. Potřebuje Node 22.13+ (Docker ho má); MySQL/PostgreSQL převeďte nejdřív na SQLite.

## Bez Dockeru

Node.js 20+ (pro převod 22.13+): `npm install && npm run build && npm run server`. Proměnné prostředí: `PORT`, `HOST`, `DATA_DIR`, `ADMIN_PASSWORD` (jen první start), `TRUST_PROXY`, `HBBS_WS`, `HBBR_WS`, `DEBUG_API` – popis v [anglickém README](README.md#without-docker).

## Aktualizace

```bash
git pull && docker compose up -d --build
```

## Bezpečnost

- 10 špatných hesel (nebo kódů) z jedné adresy zablokuje přihlašování na 5 minut. Za proxy nastavte `TRUST_PROXY=1`.
- Sdílený odkaz otevře kontakt ve webovém klientovi bez přihlášení a prohlížeč k tomu potřebuje heslo vzdáleného počítače – dávejte odkazům krátkou platnost.

## Testy

`npm test` – server s dočasnými daty: přihlášení, OTP, adresáře, sdílení a práva, zařízení, záznamy, odpojení, sdílené odkazy, registrace, ochrana proti hádání hesel, záloha/obnova a převod.
