<!-- @format -->

<p align="center">
  <img src="./brand/banner.png" alt="Xernerx Pulse — Wake • Monitor • Control" width="100%" />
</p>

<h1 align="center">Xernerx Pulse</h1>

<p align="center">
  <b>Wake • Monitor • Control</b><br />
  Local-first Wake-on-LAN &amp; Device Control Platform met optionele <b>Xernerx Cloud Sync</b> (<code>@xernerx/pulse-*</code>).
</p>

---

## Brand Assets (`brand/`)

| Asset           | Bestand                                                                     | Gebruik                                                      |
| :-------------- | :-------------------------------------------------------------------------- | :----------------------------------------------------------- |
| **App Icon**    | [`brand/icon.png`](./brand/icon.png) · [`brand/icon.svg`](./brand/icon.svg) | Desktop window/tray icon, favicon, iOS/Android app icon      |
| **Emblem Logo** | [`brand/logo.png`](./brand/logo.png) · [`brand/logo.svg`](./brand/logo.svg) | Splash screen, square press/logo card, adaptive vector crest |
| **Hero Banner** | [`brand/banner.png`](./brand/banner.png)                                    | README header, OpenGraph social preview, press kit           |

---

## Monorepo Structuur

```text
apps/
└── cloud/           (@xernerx/pulse-cloud, poort 4000) — Next.js 16 + Mongoose API + Xernerx Suite Web Dashboard
services/
└── relay/           (@xernerx/pulse-relay, poort 5000) — WebSocket Relay service (WSS via Cloudflare Tunnel / EasyPanel)
clients/
├── desktop/         (@xernerx/pulse-desktop, dev :4001) — Electron + Next.js 16 app (local-first, Setup Wizard, system tray, WOL/Scanner)
├── mobile/          (@xernerx/pulse-mobile, Expo SDK 59) — React Native app (local-first + optionele Cloud Sync)
└── headless/        (@xernerx/pulse-headless) — Optionele headless CLI/daemon (Linux systemd / Windows Scheduled Task)
packages/
├── shared/          (@xernerx/pulse-shared) — Zod schema's, pure TS 102-byte Magic Packet builder & Hybrid Client SDK
├── ui/              (@xernerx/pulse-ui) — Xernerx Suite Tailwind v4 tokens, Winged Crest logo & glassmorphic primitives
├── device-core/     (@xernerx/pulse-device-core) — Device Agent, UDP WOL-Bridge, Slimme LAN Discovery & Windows WOL helper
└── relay-core/      (@xernerx/pulse-relay-core) — Herbruikbare Fastify WebSocket Relay broker
```

## Snelstart (Lokaal)

1. _(Optioneel voor Cloud Sync)_ Kopieer `apps/cloud/.env.example` naar `apps/cloud/.env.local` en vul jouw `MONGODB_URI`, `JWT_SECRET` en `RELAY_INTERNAL_SECRET` in.
2. Start alles in één keer (Relay `:5000` + Cloud `:4000` + Electron Desktop `:4001` + Expo Mobile):
    ```powershell
    pnpm dev
    ```
    _(Desktop en Mobile werken direct lokaal zonder account; Cloud Sync is optioneel!)_

## Tests & Verificatie

```powershell
pnpm test
pnpm typecheck
pnpm build
```

## Docker / EasyPanel / Xernerx Panel

- **Losse containers (aanrader):** Bouw `apps/cloud/Dockerfile` (`:4000`, of deploy naar Vercel) + `services/relay/Dockerfile` (`:5000`) op `two-dummi` met Cloudflare Tunnel (`wss://relay.jouwdomein.nl`).
- **Gecombineerd via Compose:**
    ```powershell
    docker compose up -d --build
    ```
