# Pulpit zdalny – administracja, serwer API i klient webowy dla RustDesk

[English](README.md) · [Čeština](README.cs.md) · [Deutsch](README.de.md) · **Polski** · [Español](README.es.md)

Własny serwer towarzyszący oficjalnemu otwartemu RustDesk Server (`hbbs` / `hbbr`):

- **Administracja webowa** – użytkownicy i grupy, **książki adresowe i kontakty** (tagi, edycja zbiorcza, udostępnianie osobom i grupom: odczyt / edycja / pełna kontrola), **urządzenia** i grupy urządzeń, **dzienniki** (połączenia, transfery plików, logowania) ze zdalnym rozłączaniem, linki udostępniania, logowanie przez GitHub / Google / OIDC, **weryfikacja dwuetapowa (OTP)**, **kopia i przywracanie** oraz **import z lejianwen/rustdesk-api**.
- **API dla aplikacji RustDesk** – logowanie (hasło, kod jednorazowy, GitHub / Google / OIDC), osobiste i wspólne książki adresowe, listy urządzeń i użytkowników, heartbeat urządzeń i dzienniki połączeń.
- **Klient webowy** (`/webclient/`) – połączenie ze zdalnym komputerem w przeglądarce: obraz, mysz, klawiatura, schowek, dźwięk, czat, wybór monitora, Ctrl+Alt+Del, blokada ekranu, blokada wejścia, restart, zapisane hasła i linki udostępniania. Połączenie **z hasłem** lub **z prośbą o akceptację**.
- **Języki:** angielski, czeski, niemiecki, polski, hiszpański (przełącznik w panelu bocznym, u góry klienta webowego i na stronie logowania).

| Przegląd | Książki adresowe |
|---|---|
| ![Przegląd](docs/img/overview.png) | ![Książki](docs/img/address-books.png) |
| **Urządzenia** | **Dzienniki** |
| ![Urządzenia](docs/img/devices.png) | ![Dzienniki](docs/img/logs.png) |
| **Serwer i połączenie** | **Kopia i przywracanie** |
| ![Serwer](docs/img/server.png) | ![Kopia](docs/img/backup.png) |
| **Weryfikacja dwuetapowa** | **Klient webowy** |
| ![2FA](docs/img/2fa.png) | ![Klient webowy](docs/img/webclient.png) |

## Szybki start (Docker, zalecane)

```bash
git clone <to repozytorium> rustdesk && cd rustdesk
docker compose up -d --build
docker compose logs admin             # hasło konta "admin" z pierwszego uruchomienia
cat rustdesk-data/id_ed25519.pub      # klucz publiczny dla aplikacji
```

Otwórz `http://twoj-serwer:21114`, zaloguj się jako `admin` i uzupełnij **Serwer i połączenie → Edytuj ustawienia**. Zapora: TCP 21115–21117 i UDP 21116 (aplikacje RustDesk) oraz port administracji (21114 lub 443 za proxy).

`hbbs` jest budowany z oficjalnych źródeł z poprawką „secure TCP” ([rustdesk-server PR #706](https://github.com/rustdesk/rustdesk-server/pull/706), zob. `hbbs/Dockerfile`). Bez niej **zalogowana** aplikacja RustDesk 1.5.x nie połączy się nigdzie (`Failed to secure tcp: deadline has elapsed`). Pierwsze budowanie trwa kilka minut.

## Konfiguracja aplikacji RustDesk

Najszybciej: w **Serwer i połączenie** skopiuj **ciąg konfiguracyjny** i wklej go w aplikacji (Ustawienia → Sieć → ID/Relay server → import ze schowka). Ręcznie: ID server, Relay server, **API server** i klucz, potem zaloguj się kontem z administracji.

## HTTPS / reverse proxy (wymagane dla klienta webowego)

Przeglądarka dekoduje obraz tylko na bezpiecznych stronach (**HTTPS** lub `localhost`). Za proxy ustaw `TRUST_PROXY=1` i w administracji **API server** = `https://twoja-domena`. Proxy musi przepuszczać WebSockety (`/ws/id`, `/ws/relay`) i wysyłanie plików do ~500 MB.

| Wariant | Przykład |
|---|---|
| nginx na hoście | [`deploy/nginx.conf`](deploy/nginx.conf) |
| Traefik w Dockerze | [`deploy/docker-compose.traefik.yml`](deploy/docker-compose.traefik.yml) |
| nginx-proxy + acme-companion | [`deploy/docker-compose.nginx-proxy.yml`](deploy/docker-compose.nginx-proxy.yml) |
| Kubernetes (ingress-nginx + cert-manager) | [`deploy/kubernetes.yaml`](deploy/kubernetes.yaml) |
| Caddy | `rustdesk.example.com { reverse_proxy 127.0.0.1:21114 }` |

## Weryfikacja dwuetapowa (OTP)

W **Moje konto → Weryfikacja dwuetapowa** zeskanuj kod QR aplikacją uwierzytelniającą i potwierdź pierwszym kodem. Od tej chwili administracja, klient webowy i **aplikacja RustDesk** wymagają także 6-cyfrowego kodu. Administrator może wyłączyć OTP użytkownikowi (zgubiony telefon).

## Kopia i przywracanie

**Serwer i połączenie → Kopia i przywracanie**: pobierz kopię (jeden plik JSON ze wszystkimi danymi), przywróć z pliku (obecny stan zostaje najpierw zachowany) i zarządzaj kopiami na serwerze (automatyczne codziennie, 7 dni). Klucze RustDesk Server (`rustdesk-data/`) zabezpiecz osobno.

## Import z lejianwen/rustdesk-api

1. Pobierz `rustdeskapi.db` z folderu danych starego serwera (w Dockerze folder podłączony jako `/app/data`).
2. **Serwer i połączenie → Import ze starego serwera** → wybierz plik → Importuj.
3. Skopiuj stare klucze (`id_ed25519`, `id_ed25519.pub`) do `rustdesk-data/` i `docker compose restart hbbs hbbr`.

Przenoszone są użytkownicy z hasłami, grupy, książki, kontakty, tagi, udostępnienia, urządzenia, logowania aplikacji, dostawcy OAuth i dzienniki.

## Bez Dockera, aktualizacja, testy

`npm install && npm run build && npm run server` (Node.js 20+, do importu 22.13+). Zmienne środowiskowe: [angielskie README](README.md#without-docker). Aktualizacja: `git pull && docker compose up -d --build`. Testy: `npm test`.
