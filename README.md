# Vzdálená plocha – administrace a webový klient pro RustDesk

Vlastní server k oficiálnímu otevřenému RustDesk Serveru. Obsahuje:

- **Webovou administraci** – účty a skupiny uživatelů, **adresáře a kontakty** (štítky, hromadné úpravy, sdílení adresářů s lidmi a skupinami s právy čtení / úpravy / plná správa), **zařízení** a skupiny zařízení, **záznamy** (připojení, přenosy souborů, přihlášení) včetně vzdáleného odpojení, sdílené odkazy, přihlašování přes GitHub / Google / OIDC, nastavení serveru a vlastní účet (heslo, propojené účty, aktivní přihlášení).
- **API pro aplikace RustDesk** – přihlášení (i přes GitHub / Google / OIDC), adresáře (osobní i sdílené), seznam zařízení a uživatelů, hlášení zařízení a záznamy připojení.
- **Webového klienta** (`/webclient/`) – připojení ke vzdálenému počítači přímo z prohlížeče: obraz, myš, klávesnice, schránka, zvuk, chat, výběr monitoru, Ctrl+Alt+Del, uložení hesla do adresáře a jednorázové sdílené odkazy.

Vzhledově i kódem jde o vlastní řešení; funkcemi odpovídá projektům lejianwen/rustdesk-api a rustdesk-api-web.

**Jazyky:** čeština, angličtina, němčina, polština, španělština – přepínač je vlevo dole v administraci, nahoře ve webovém klientovi a na přihlašovací stránce. Výchozí jazyk se vezme z prohlížeče.

**Webový klient** se umí připojit dvěma způsoby: **s heslem** z aplikace RustDesk, nebo **požádat o přijetí** (na druhém počítači vyskočí dotaz a uživatel připojení potvrdí). V horní liště spojení jsou ikony: obnovit obraz, zamknout obrazovku, zablokovat / odblokovat myš a klávesnici na druhé straně (stejné tlačítko), restart (potvrzuje se druhým kliknutím) a informace o počítači.

Funguje ve dvou režimech:

| Režim | Jak spustit | Co umí |
|---|---|---|
| **Ukázka** | jen statické soubory | administrace proklikatelná, data jen v prohlížeči (přihlášení `admin`/`admin`); webový klient se v ukázce nepřipojí |
| **Server** | `node server/server.mjs` | skutečná data na disku, propojení s aplikacemi RustDesk a webový klient |

## Sestavení

Potřebujete Node.js 20 nebo novější.

```bash
npm install
npm run build          # vytvoří složku dist/ (statické stránky administrace i webového klienta)
```

Ukázku lze obsloužit jakýmkoli statickým webovým serverem nad složkou `dist` (např. `npx serve dist`). Otevírat `index.html` přímo z disku nefunguje.

## Ostrý provoz

```bash
npm run build
npm run server         # běží na http://localhost:21114
```

Při prvním spuštění se vytvoří účet `admin` a jeho heslo se vypíše do konzole. Nastavení proměnnými prostředí:

| Proměnná | Výchozí | Význam |
|---|---|---|
| `PORT`, `HOST` | `21114`, `0.0.0.0` | kde server poslouchá |
| `DATA_DIR` | `data/` | kam se ukládají data (`data.json`, denní zálohy) |
| `ADMIN_PASSWORD` | náhodné | heslo účtu `admin`, jen při úplně prvním spuštění |
| `TRUST_PROXY` | vypnuto | `1`, pokud před serverem běží reverzní proxy (Caddy, nginx) |
| `HBBS_WS`, `HBBR_WS` | `127.0.0.1:21118`, `127.0.0.1:21119` | kde webový klient najde WebSocket porty hbbs a hbbr |
| `DEBUG_API` | vypnuto | `1` = vypisovat požadavky aplikací RustDesk (hesla skrytá) – pro hledání chyb |

### Všechno najednou přes Docker (doporučeno)

`docker-compose.yml` spustí **oficiální RustDesk Server** (`hbbs` = ID server, `hbbr` = relay) a k němu tento server. Všechny tři služby běží v síti hostitele.

```bash
docker compose up -d
docker compose logs admin             # heslo účtu admin z prvního spuštění
cat rustdesk-data/id_ed25519.pub      # veřejný klíč pro aplikace
```

Na firewallu otevřete TCP 21115–21117 a UDP 21116 (pro aplikace RustDesk) a port administrace (21114, nebo 443 přes proxy). Porty 21118–21119 ven otevírat nemusíte – webový klient k nim chodí přes tento server.

### HTTPS (nutné pro webového klienta)

Prohlížeče dovolí dekódovat obraz (WebCodecs) jen na zabezpečené stránce, tedy přes **HTTPS** nebo na `localhost`. Přes obyčejné `http://` z jiného počítače webový klient obraz nezobrazí (ukáže upozornění). Nejjednodušší je Caddy, které si certifikát vyřídí samo:

```
rustdesk.example.cz {
    reverse_proxy 127.0.0.1:21114
}
```

(Caddy přeposílá i WebSocket spojení `/ws/id` a `/ws/relay`, které webový klient potřebuje.) U nginx je potřeba pro `/ws/` povolit `Upgrade`/`Connection` hlavičky. Za proxy nastavte `TRUST_PROXY=1` – server po 10 špatných heslech z jedné adresy zablokuje přihlašování na 5 minut a bez toho by všechny návštěvníky považoval za jednu adresu.

Po zapnutí HTTPS vyplňte v administraci (Server a připojení) **adresu API serveru** `https://rustdesk.example.cz`, aby odkazy a přihlašování přes účty používaly správnou adresu.

### Přihlášení přes GitHub / Google / OIDC

V administraci: Správa → Přihlášení přes účty. U poskytovatele (GitHub OAuth App, Google Cloud Console, Keycloak/Authentik…) zaregistrujte adresu pro návrat, kterou administrace ukáže (`https://vase-adresa/api/oidc/callback`). Účty lze propojit v sekci Můj účet, případně nechat při prvním přihlášení automaticky založit.

### Nastavení aplikace RustDesk

V aplikaci: Nastavení → Síť → ID server, Relay server, **API server** (`https://vase-adresa` nebo `http://vas-server:21114`) a Klíč. Rychleji: v administraci (Server a připojení) zkopírujte **konfigurační řetězec** (stejný formát, jaký RustDesk sám exportuje) a v aplikaci ho vložte tlačítkem pro import ze schránky. Pak se v aplikaci přihlaste účtem z administrace. V adresáři uvidíte svůj osobní adresář a adresáře, které s vámi někdo sdílí. Počítače s nastaveným API serverem se samy objeví mezi zařízeními a hlásí připojení do záznamů.

### Záloha a aktualizace

- **Automatická záloha:** server jednou denně uloží kopii dat do `data/backups/` a nechá si posledních 7 dní. Obnova: zastavte server, zkopírujte vybraný soubor jako `data/data.json` a server znovu spusťte.
- **Ruční záloha:** zkopírujte složky `data/` a `rustdesk-data/` (klíče RustDesk Serveru – bez nich by se všechny aplikace musely nastavit znovu).
- **Aktualizace:** `docker compose pull && docker compose up -d --build`.
- Adresáře lze v administraci stáhnout a nahrát jako tabulku CSV.

### Převod ze starého rustdesk-api (lejianwen)

1. Na starém serveru stáhněte soubor `rustdeskapi.db` ze složky s daty (v Dockeru složka připojená jako `/app/data`, typicky `./data/rustdeskapi.db`).
2. V administraci: Správa → **Převod ze starého serveru** → vyberte soubor → Převést. (Nebo z příkazové řádky: `npm run import-lejianwen -- /cesta/k/rustdeskapi.db`.)
3. Klíče starého RustDesk Serveru (`id_ed25519`, `id_ed25519.pub`) zkopírujte do `rustdesk-data/` a `docker compose restart hbbs hbbr` – aplikace pak není potřeba přenastavovat.

Přenese se: uživatelé i s hesly (bcrypt i starší md5 – po prvním přihlášení se přepíšou na scrypt), skupiny, adresáře, kontakty, štítky, sdílení, zařízení, platná přihlášení aplikací, poskytovatelé OAuth a záznamy. Data se přidají k současným, účet se stejným jménem se spojí, před převodem se uloží záloha a převod jde bezpečně opakovat. Čtení SQLite potřebuje Node 22.13+ (obraz Dockeru ho má). MySQL/PostgreSQL převeďte nejdřív na SQLite.

### Bezpečnost sdílených odkazů

Sdílený odkaz otevře jeden kontakt ve webovém klientovi bez přihlášení. Prohlížeč k tomu potřebuje heslo vzdáleného počítače, takže ho kdokoli s odkazem může získat. Dávejte odkazům krátkou platnost a nepotřebné mažte.

## Testy

```bash
npm test
```

Spustí server s dočasnými daty a zkontroluje přihlášení, adresáře (staré i nové API aplikace), sdílení a práva, hlášení zařízení, záznamy připojení, vzdálené odpojení, sdílené odkazy, registraci a ochranu proti hádání hesel.
