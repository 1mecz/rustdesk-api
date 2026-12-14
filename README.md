# Remote Desktop – admin, API server and web client for RustDesk

**English** · [Čeština](README.cs.md) · [Deutsch](README.de.md) · [Polski](README.pl.md) · [Español](README.es.md)

A self-hosted companion to the official open-source RustDesk Server (`hbbs` / `hbbr`):

- **Web admin** – users and groups, **address books and contacts** (tags, bulk edits, sharing with people and groups as read / edit / full control), **devices** and device groups, **logs** (connections, file transfers, sign-ins) with remote disconnect, share links, sign-in with GitHub / Google / OIDC, **two-factor authentication (OTP)**, **backup & restore**, and **import from lejianwen/rustdesk-api**.
- **API for the RustDesk apps** – sign-in (password, one-time code, GitHub / Google / OIDC), personal and shared address books, device and user lists, device heartbeat and connection logs.
- **Web client** (`/webclient/`) – connect to a remote computer straight from the browser: picture, mouse, keyboard (plus a full on-screen keyboard with Czech / US layout and one-click shortcuts), clipboard, sound, chat, monitor switch, Ctrl+Alt+Del, lock screen, block input, restart, saved passwords and one-off share links. Connect **with the password** or **ask the remote user to accept**.
- **Languages:** English, Czech, German, Polish, Spanish (switch in the sidebar, the web client's top bar and on the sign-in page; the default follows the browser).
- **Light and dark look** – follows the system setting; the moon / sun button next to the language switch changes it.

Own code and own look; feature-wise it matches lejianwen/rustdesk-api + rustdesk-api-web. No runtime npm dependencies on the server.

| Overview | Address books |
|---|---|
| ![Overview](docs/img/overview.png) | ![Address books](docs/img/address-books.png) |
| **Devices** | **Logs** |
| ![Devices](docs/img/devices.png) | ![Logs](docs/img/logs.png) |
| **Server & connection** (config string for the app) | **Backup & restore** |
| ![Server](docs/img/server.png) | ![Backup](docs/img/backup.png) |
| **Two-factor authentication** | **Web client** |
| ![2FA](docs/img/2fa.png) | ![Web client](docs/img/webclient.png) |

## Quick start (Docker, recommended)

`docker-compose.yml` starts the **official RustDesk Server** (`hbbs` = ID server, `hbbr` = relay) and this admin. All three use the host network.

`hbbs` is built from the official source plus the "secure TCP" fix ([rustdesk-server PR #706](https://github.com/rustdesk/rustdesk-server/pull/706)), see `hbbs/Dockerfile`. Without it a RustDesk 1.5.x app that is **signed in** to the API cannot connect to anything (`Failed to secure tcp: deadline has elapsed`). The first build takes a few minutes. When an official release contains the fix, put `image: rustdesk/rustdesk-server:latest` back.

```bash
git clone <this repository> rustdesk && cd rustdesk
docker compose up -d --build
docker compose logs admin             # password of the "admin" account from the first start
cat rustdesk-data/id_ed25519.pub      # public key for the apps
```

Open `http://your-server:21114`, sign in as `admin`, and fill in **Server & connection → Edit settings** (ID server, relay server, API server, key).

Firewall: open TCP 21115–21117 and UDP 21116 (RustDesk apps) and the admin port (21114, or 443 behind a proxy). Ports 21118–21119 do not need to be public – the web client reaches them through this server.

## Set up the RustDesk app

Fastest: in **Server & connection** copy the **configuration string** and paste it in the app (Settings → Network → ID/Relay server → import from clipboard). It is the same format the RustDesk app exports.

By hand: Settings → Network → ID server, Relay server, **API server** (`https://your-domain` or `http://your-server:21114`) and Key. Then sign in in the app with an account from the admin. You will see your personal address book and the ones shared with you; computers with the API server set appear under Devices and report connections to the logs.

## HTTPS / reverse proxy (needed for the web client)

Browsers decode the remote picture (WebCodecs) only on secure pages – **HTTPS** or `localhost`. Behind any proxy set `TRUST_PROXY=1` for the admin and, in the admin, the **API server** to `https://your-domain`. The proxy must pass WebSockets (`/ws/id`, `/ws/relay`) and allow uploads up to ~500 MB (import / restore).

| Setup | Example |
|---|---|
| nginx on the host | [`deploy/nginx.conf`](deploy/nginx.conf) |
| Traefik in Docker (Let's Encrypt) | [`deploy/docker-compose.traefik.yml`](deploy/docker-compose.traefik.yml) |
| nginx-proxy + acme-companion in Docker | [`deploy/docker-compose.nginx-proxy.yml`](deploy/docker-compose.nginx-proxy.yml) |
| Kubernetes (ingress-nginx + cert-manager) | [`deploy/kubernetes.yaml`](deploy/kubernetes.yaml) |
| Caddy | below |

```
rustdesk.example.com {
    reverse_proxy 127.0.0.1:21114
}
```

In the Docker proxy variants the admin runs in the proxy network and reaches `hbbs`/`hbbr` on the host through `host.docker.internal` – if a host firewall (ufw) blocks traffic from Docker networks, allow ports 21118–21119 from them.

## Two-factor authentication (OTP)

Every user can turn it on in **My account → Two-factor authentication**: scan the QR code with Google Authenticator, Microsoft Authenticator, Aegis, 2FAS… and confirm with the first code. From then on the password alone is not enough – the admin, the web client and the **RustDesk app** ask for the 6-digit code (the app shows its own code dialog). An admin can switch it off for a user who lost the phone (Users → shield button). Sign-in through GitHub / Google / OIDC is left to the provider's own 2FA.

### Locked out? Rescue commands

Run on the server (they work while the admin is running, and also when it is stopped):

```bash
docker compose exec admin node server/cli.mjs otp-off admin          # turn off OTP for "admin"
docker compose exec admin node server/cli.mjs password admin         # new random password (or: password admin MyNewPass)
docker compose exec admin node server/cli.mjs admin jana             # make "jana" an admin and unblock her
docker compose exec admin node server/cli.mjs unlock                 # lift the 5-minute block after too many wrong passwords
docker compose exec admin node server/cli.mjs users                  # list accounts (admin, OTP, blocked)
```

Without Docker: `node server/cli.mjs …` in the project folder.

## Backup & restore

**Server & connection → Backup & restore** (admins):

- **Download backup** – all data in one JSON file (users incl. password hashes and OTP keys, address books, devices, logs, settings). Keep it safe.
- **Restore from a file** – replaces all data; the current state is saved to `data/backups/pred-obnovou-*.json` first.
- **Backups on the server** – automatic daily backups (last 7 days are kept), manual ones and the ones made before an import/restore; download, restore or delete each.

The RustDesk Server keys (`rustdesk-data/`) are not part of it – back them up separately; without them every app would have to be set up again.

## Import from lejianwen/rustdesk-api

1. On the old server download `rustdeskapi.db` from its data folder (in Docker the folder mounted as `/app/data`, typically `./data/rustdeskapi.db`).
2. In the admin: **Server & connection → Import from old server** → choose the file → Import. (Or on the command line: `npm run import-lejianwen -- /path/to/rustdeskapi.db`.)
3. Copy the old RustDesk Server keys (`id_ed25519`, `id_ed25519.pub`) into `rustdesk-data/` and `docker compose restart hbbs hbbr` – the apps then need no changes.

Imported: users with their passwords (bcrypt and the older md5 – rehashed to scrypt at the next sign-in), groups, address books, contacts, tags, sharing, devices, valid app sign-ins, OAuth providers and logs. Data is merged with what is already there, an account with the same username is merged, a backup is made first and the import can be repeated safely. Reading SQLite needs Node 22.13+ (the Docker image has it); convert MySQL/PostgreSQL to SQLite first.

## Without Docker

Node.js 20+ (22.13+ for the import).

```bash
npm install
npm run build          # static pages into dist/
npm run server         # http://localhost:21114
```

| Variable | Default | Meaning |
|---|---|---|
| `PORT`, `HOST` | `21114`, `0.0.0.0` | where the server listens |
| `DATA_DIR` | `data/` | data (`data.json`, `backups/`) |
| `ADMIN_PASSWORD` | random | password of `admin`, used only on the very first start |
| `TRUST_PROXY` | off | `1` when a reverse proxy sits in front (real client IPs, https links) |
| `HBBS_WS`, `HBBR_WS` | `127.0.0.1:21118`, `127.0.0.1:21119` | where the web client bridge finds the hbbs/hbbr WebSocket ports |
| `DEBUG_API` | off | `1` = log requests from the RustDesk apps (passwords masked) |

Without the server (`npx serve dist`) the admin runs as a clickable **demo** with data in the browser (`admin`/`admin`).

## Updating

```bash
git pull && docker compose up -d --build
```

## Security notes

- 10 wrong passwords (or codes) from one address lock sign-in for 5 minutes. Behind a proxy set `TRUST_PROXY=1`, otherwise all visitors look like one address.
- A share link opens one contact in the web client without signing in, and the browser needs the remote password for that – give links a short lifetime and delete unused ones.

## Tests

```bash
npm test
```

Starts the server with temporary data and checks sign-in, OTP, address books (old and new app API), sharing and permissions, device reports, connection logs, remote disconnect, share links, registration, brute-force protection, backup/restore and the import.
