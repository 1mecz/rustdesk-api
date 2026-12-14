# Remotedesktop – Verwaltung, API-Server und Web-Client für RustDesk

[English](README.md) · [Čeština](README.cs.md) · **Deutsch** · [Polski](README.pl.md) · [Español](README.es.md)

Ein selbst gehosteter Begleiter zum offiziellen quelloffenen RustDesk Server (`hbbs` / `hbbr`):

- **Web-Verwaltung** – Benutzer und Gruppen, **Adressbücher und Kontakte** (Tags, Mehrfachbearbeitung, Freigabe an Personen und Gruppen: lesen / bearbeiten / Vollzugriff), **Geräte** und Gerätegruppen, **Protokolle** (Verbindungen, Dateiübertragungen, Anmeldungen) mit Fern-Trennung, Freigabelinks, Anmeldung über GitHub / Google / OIDC, **Zwei-Faktor-Authentifizierung (OTP)**, **Sicherung & Wiederherstellung** und **Import aus lejianwen/rustdesk-api**.
- **API für die RustDesk-Apps** – Anmeldung (Passwort, Einmalcode, GitHub / Google / OIDC), persönliche und geteilte Adressbücher, Geräte- und Benutzerlisten, Geräte-Heartbeat und Verbindungsprotokolle.
- **Web-Client** (`/webclient/`) – Verbindung zum entfernten Computer direkt im Browser: Bild, Maus, Tastatur, Zwischenablage, Ton, Chat, Monitorwahl, Strg+Alt+Entf, Bildschirm sperren, Eingabe sperren, Neustart, gespeicherte Passwörter und Freigabelinks. Verbinden **mit Passwort** oder **mit Annahme-Anfrage**.
- **Sprachen:** Englisch, Tschechisch, Deutsch, Polnisch, Spanisch (Umschalter in der Seitenleiste, oben im Web-Client und auf der Anmeldeseite; Standard nach Browser).

| Übersicht | Adressbücher |
|---|---|
| ![Übersicht](docs/img/overview.png) | ![Adressbücher](docs/img/address-books.png) |
| **Geräte** | **Protokolle** |
| ![Geräte](docs/img/devices.png) | ![Protokolle](docs/img/logs.png) |
| **Server & Verbindung** | **Sicherung & Wiederherstellung** |
| ![Server](docs/img/server.png) | ![Sicherung](docs/img/backup.png) |
| **Zwei-Faktor-Authentifizierung** | **Web-Client** |
| ![2FA](docs/img/2fa.png) | ![Web-Client](docs/img/webclient.png) |

## Schnellstart (Docker, empfohlen)

```bash
git clone <dieses Repository> rustdesk && cd rustdesk
docker compose up -d --build
docker compose logs admin             # Passwort des Kontos "admin" vom ersten Start
cat rustdesk-data/id_ed25519.pub      # öffentlicher Schlüssel für die Apps
```

`http://ihr-server:21114` öffnen, als `admin` anmelden und **Server & Verbindung → Einstellungen bearbeiten** ausfüllen. Firewall: TCP 21115–21117 und UDP 21116 (RustDesk-Apps) sowie der Verwaltungsport (21114 bzw. 443 hinter einem Proxy).

`hbbs` wird aus den offiziellen Quellen mit dem „secure TCP“-Fix gebaut ([rustdesk-server PR #706](https://github.com/rustdesk/rustdesk-server/pull/706), siehe `hbbs/Dockerfile`). Ohne ihn kann sich eine **angemeldete** RustDesk-App 1.5.x nirgends verbinden (`Failed to secure tcp: deadline has elapsed`). Der erste Build dauert einige Minuten.

## RustDesk-App einrichten

Am schnellsten: unter **Server & Verbindung** die **Konfigurationszeichenfolge** kopieren und in der App einfügen (Einstellungen → Netzwerk → ID/Relay-Server → Import aus der Zwischenablage). Manuell: ID-Server, Relay-Server, **API-Server** und Schlüssel eintragen, dann in der App mit einem Konto aus der Verwaltung anmelden.

## HTTPS / Reverse-Proxy (für den Web-Client nötig)

Der Browser dekodiert das Bild nur auf sicheren Seiten (**HTTPS** oder `localhost`). Hinter einem Proxy `TRUST_PROXY=1` setzen und in der Verwaltung den **API-Server** auf `https://ihre-domain` stellen. Der Proxy muss WebSockets (`/ws/id`, `/ws/relay`) durchlassen und Uploads bis ~500 MB erlauben.

| Variante | Beispiel |
|---|---|
| nginx auf dem Host | [`deploy/nginx.conf`](deploy/nginx.conf) |
| Traefik in Docker | [`deploy/docker-compose.traefik.yml`](deploy/docker-compose.traefik.yml) |
| nginx-proxy + acme-companion | [`deploy/docker-compose.nginx-proxy.yml`](deploy/docker-compose.nginx-proxy.yml) |
| Kubernetes (ingress-nginx + cert-manager) | [`deploy/kubernetes.yaml`](deploy/kubernetes.yaml) |
| Caddy | `rustdesk.example.com { reverse_proxy 127.0.0.1:21114 }` |

## Zwei-Faktor-Authentifizierung (OTP)

Unter **Mein Konto → Zwei-Faktor-Authentifizierung** den QR-Code mit einer Authenticator-App scannen und mit dem ersten Code bestätigen. Danach verlangen Verwaltung, Web-Client und **RustDesk-App** zusätzlich den 6-stelligen Code. Ein Administrator kann OTP für einen Benutzer abschalten (Telefon verloren).

## Sicherung & Wiederherstellung

**Server & Verbindung → Sicherung & Wiederherstellung**: Sicherung herunterladen (eine JSON-Datei mit allen Daten), aus Datei wiederherstellen (der aktuelle Stand wird vorher gesichert) und die Sicherungen auf dem Server verwalten (täglich automatisch, 7 Tage). Die Schlüssel des RustDesk Servers (`rustdesk-data/`) separat sichern.

## Import aus lejianwen/rustdesk-api

1. `rustdeskapi.db` aus dem Datenordner des alten Servers herunterladen (in Docker der als `/app/data` eingebundene Ordner).
2. **Server & Verbindung → Import vom alten Server** → Datei wählen → Importieren.
3. Die alten Schlüssel (`id_ed25519`, `id_ed25519.pub`) nach `rustdesk-data/` kopieren und `docker compose restart hbbs hbbr`.

Übernommen werden Benutzer samt Passwörtern, Gruppen, Adressbücher, Kontakte, Tags, Freigaben, Geräte, App-Anmeldungen, OAuth-Anbieter und Protokolle.

## Ohne Docker, Aktualisierung, Tests

`npm install && npm run build && npm run server` (Node.js 20+, für den Import 22.13+). Umgebungsvariablen siehe [englisches README](README.md#without-docker). Aktualisieren: `git pull && docker compose up -d --build`. Tests: `npm test`.
