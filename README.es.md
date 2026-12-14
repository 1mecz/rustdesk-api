# Escritorio remoto – administración, servidor API y cliente web para RustDesk

[English](README.md) · [Čeština](README.cs.md) · [Deutsch](README.de.md) · [Polski](README.pl.md) · **Español**

Un complemento autoalojado para el RustDesk Server oficial de código abierto (`hbbs` / `hbbr`):

- **Administración web** – usuarios y grupos, **libretas y contactos** (etiquetas, edición masiva, uso compartido con personas y grupos: lectura / edición / control total), **dispositivos** y grupos de dispositivos, **registros** (conexiones, transferencias de archivos, inicios de sesión) con desconexión remota, enlaces compartidos, inicio de sesión con GitHub / Google / OIDC, **verificación en dos pasos (OTP)**, **copia y restauración** e **importación desde lejianwen/rustdesk-api**.
- **API para las aplicaciones RustDesk** – inicio de sesión (contraseña, código de un solo uso, GitHub / Google / OIDC), libretas personales y compartidas, listas de dispositivos y usuarios, heartbeat y registros de conexión.
- **Cliente web** (`/webclient/`) – conexión a un equipo remoto desde el navegador: imagen, ratón, teclado, portapapeles, sonido, chat, cambio de monitor, Ctrl+Alt+Supr, bloqueo de pantalla, bloqueo de entrada, reinicio, contraseñas guardadas y enlaces compartidos. Conexión **con contraseña** o **pidiendo que el usuario remoto acepte**.
- **Idiomas:** inglés, checo, alemán, polaco, español (selector en la barra lateral, arriba en el cliente web y en la página de inicio de sesión).

| Resumen | Libretas |
|---|---|
| ![Resumen](docs/img/overview.png) | ![Libretas](docs/img/address-books.png) |
| **Dispositivos** | **Registros** |
| ![Dispositivos](docs/img/devices.png) | ![Registros](docs/img/logs.png) |
| **Servidor y conexión** | **Copia y restauración** |
| ![Servidor](docs/img/server.png) | ![Copia](docs/img/backup.png) |
| **Verificación en dos pasos** | **Cliente web** |
| ![2FA](docs/img/2fa.png) | ![Cliente web](docs/img/webclient.png) |

## Inicio rápido (Docker, recomendado)

```bash
git clone <este repositorio> rustdesk && cd rustdesk
docker compose up -d --build
docker compose logs admin             # contraseña de la cuenta "admin" del primer arranque
cat rustdesk-data/id_ed25519.pub      # clave pública para las aplicaciones
```

Abra `http://su-servidor:21114`, inicie sesión como `admin` y complete **Servidor y conexión → Editar configuración**. Cortafuegos: TCP 21115–21117 y UDP 21116 (aplicaciones RustDesk) y el puerto de la administración (21114 o 443 tras un proxy).

`hbbs` se compila desde las fuentes oficiales con la corrección «secure TCP» ([rustdesk-server PR #706](https://github.com/rustdesk/rustdesk-server/pull/706), vea `hbbs/Dockerfile`). Sin ella, una app RustDesk 1.5.x **con sesión iniciada** no puede conectarse a ningún equipo (`Failed to secure tcp: deadline has elapsed`). La primera compilación tarda unos minutos.

## Configurar la aplicación RustDesk

Lo más rápido: en **Servidor y conexión** copie la **cadena de configuración** y péguela en la aplicación (Ajustes → Red → Servidor ID/Relay → importar del portapapeles). A mano: servidor ID, servidor relay, **servidor API** y clave; luego inicie sesión con una cuenta de la administración.

## HTTPS / proxy inverso (necesario para el cliente web)

El navegador solo decodifica la imagen en páginas seguras (**HTTPS** o `localhost`). Tras un proxy ponga `TRUST_PROXY=1` y en la administración el **servidor API** = `https://su-dominio`. El proxy debe dejar pasar WebSockets (`/ws/id`, `/ws/relay`) y subidas de hasta ~500 MB.

| Variante | Ejemplo |
|---|---|
| nginx en el host | [`deploy/nginx.conf`](deploy/nginx.conf) |
| Traefik en Docker | [`deploy/docker-compose.traefik.yml`](deploy/docker-compose.traefik.yml) |
| nginx-proxy + acme-companion | [`deploy/docker-compose.nginx-proxy.yml`](deploy/docker-compose.nginx-proxy.yml) |
| Kubernetes (ingress-nginx + cert-manager) | [`deploy/kubernetes.yaml`](deploy/kubernetes.yaml) |
| Caddy | `rustdesk.example.com { reverse_proxy 127.0.0.1:21114 }` |

## Verificación en dos pasos (OTP)

En **Mi cuenta → Verificación en dos pasos** escanee el código QR con una aplicación de autenticación y confirme con el primer código. A partir de entonces la administración, el cliente web y la **aplicación RustDesk** piden también el código de 6 dígitos. Un administrador puede desactivarla a un usuario (móvil perdido).

## Copia y restauración

**Servidor y conexión → Copia y restauración**: descargar una copia (un archivo JSON con todos los datos), restaurar desde archivo (antes se guarda el estado actual) y gestionar las copias del servidor (automáticas a diario, 7 días). Guarde aparte las claves del RustDesk Server (`rustdesk-data/`).

## Importar desde lejianwen/rustdesk-api

1. Descargue `rustdeskapi.db` de la carpeta de datos del servidor antiguo (en Docker, la carpeta montada como `/app/data`).
2. **Servidor y conexión → Importar del servidor antiguo** → elija el archivo → Importar.
3. Copie las claves antiguas (`id_ed25519`, `id_ed25519.pub`) en `rustdesk-data/` y `docker compose restart hbbs hbbr`.

Se importan usuarios con sus contraseñas, grupos, libretas, contactos, etiquetas, uso compartido, dispositivos, sesiones de las aplicaciones, proveedores OAuth y registros.

## Sin Docker, actualización, pruebas

`npm install && npm run build && npm run server` (Node.js 20+, 22.13+ para importar). Variables de entorno: [README en inglés](README.md#without-docker). Actualizar: `git pull && docker compose up -d --build`. Pruebas: `npm test`.
