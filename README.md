# Vzdálená plocha – administrace pro RustDesk

Vlastní webová administrace a API server pro aplikaci RustDesk: účty, **adresáře a kontakty** (se štítky), seznam **zařízení** a údaje pro připojení. Napsaný od nuly, bez cizích knihoven.

Funguje ve dvou režimech:

| Režim | Jak spustit | Co umí |
|---|---|---|
| **Ukázka** | jen statické soubory | vše proklikatelné, data se ukládají jen v prohlížeči (přihlášení `admin`/`admin`) |
| **Server** | `node server/server.mjs` | skutečná data na disku a propojení s aplikacemi RustDesk (přihlášení, adresář, zařízení) |

## Ukázka (statické soubory)

```bash
npm install
npm run build
npx serve dist        # nebo jakýkoli jiný statický webový server nad složkou dist
```

Otevírat `index.html` přímo z disku nefunguje, je potřeba webový server.

## Ostrý provoz s aplikacemi RustDesk

Potřebujete Node.js 18 nebo novější.

```bash
npm run build
npm run server        # běží na http://localhost:21114
```

Při prvním spuštění se vytvoří účet `admin` a jeho heslo se vypíše do konzole (vlastní heslo nastavíte proměnnou `ADMIN_PASSWORD`). Data se ukládají do `data/data.json` (jinou složku nastavíte proměnnou `DATA_DIR`, port proměnnou `PORT`).

### Všechno najednou přes Docker (doporučeno)

`docker-compose.yml` spustí **oficiální otevřený RustDesk Server** (`hbbs` = ID server, `hbbr` = relay) a k němu tuto administraci:

```bash
docker compose up -d
docker compose logs admin             # heslo účtu admin z prvního spuštění
cat rustdesk-data/id_ed25519.pub      # veřejný klíč pro aplikace
```

Na firewallu otevřete porty TCP 21114–21117 a UDP 21116 (21118–21119, pokud chcete webového klienta RustDesk). Pro přístup z internetu dejte administraci před reverzní proxy s HTTPS (např. Caddy nebo nginx) a nastavte `TRUST_PROXY=1`. Server totiž po 10 špatných heslech z jedné adresy zablokuje přihlašování na 5 minut a za proxy by jinak všechny návštěvníky považoval za jednu adresu.

### Záloha a aktualizace

- **Automatická záloha:** server jednou denně uloží kopii dat do `data/backups/` a nechá si posledních 7 dní. Obnova: zastavte server, zkopírujte vybraný soubor jako `data/data.json` a server znovu spusťte.
- **Ruční záloha:** zkopírujte složky `data/` (účty, adresáře, zařízení) a `rustdesk-data/` (klíče RustDesk Serveru). Bez klíčů by se všechny aplikace musely nastavit znovu.
- **Aktualizace:** `docker compose pull && docker compose up -d --build`.
- Jednotlivé adresáře lze v administraci také stáhnout a nahrát jako tabulku CSV (tlačítka „Stáhnout“ a „Nahrát“).

### Nastavení aplikace RustDesk

V aplikaci: Nastavení → Síť → ID server, Relay server, **API server** (`http://vas-server:21114`, nebo vaše HTTPS adresa) a Klíč. Pak se v aplikaci přihlaste účtem z administrace. Na kartě Adresář uvidíte adresář označený „v aplikaci“.

## Testy

```bash
npm test
```

Testy spustí server s dočasnými daty a zkontrolují přihlášení, synchronizaci adresáře s aplikací, hlášení zařízení a oprávnění.
