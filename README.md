<!-- @format -->

<p align="center">
  <img src="./brand/banner.png" alt="Xernerx Pulse Banner" width="100%">
</p>

<p align="center">
  <b>Local-first Wake-on-LAN, interactive device mesh, and cross-platform remote power orchestration.</b>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/status-active-success?style=for-the-badge&logo=none" alt="Status">
  <img src="https://img.shields.io/badge/ecosystem-monorepo-informational?style=for-the-badge&logo=pnpm" alt="Ecosystem">
  <img src="https://img.shields.io/badge/stack-Next.js_%7C_Electron_%7C_Expo_%7C_TypeScript-blue?style=for-the-badge&logo=next.js" alt="Tech Stack">
</p>

<p align="center">
  <a href="https://pulse.xernerx.com"><img src="https://img.shields.io/badge/Cloud_Dashboard-pulse.xernerx.com-6c5ce7?style=flat-square&logo=vercel&logoColor=white" alt="Pulse Cloud"></a>
  <a href="https://github.com/Xernerx/pulse/releases"><img src="https://img.shields.io/github/v/release/Xernerx/pulse?style=flat-square&label=Latest%20Release&color=6c5ce7" alt="Latest Release"></a>
  <img src="https://api.xernerx.com/v1/status/badge.svg" alt="Xernerx Status" />
</p>

---

## 🧭 Ecosystem Directory

### 🌐 Cloud & Real-Time Services (`apps/*`, `services/*`)

| Service                                          | Dev Port | Production                                                         | Description                                                                                             |
| :----------------------------------------------- | :------- | :----------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------ |
| **[Pulse Cloud](./apps/cloud/package.json)**     | `4000`   | [`pulse.xernerx.com`](https://pulse.xernerx.com)                   | Next.js 16 + MongoDB web dashboard, REST API, device & site sync, wallpaper sync, and GitHub releases   |
| **[Pulse Relay](./services/relay/package.json)** | `5000`   | [`wss://relay.pulse.xernerx.com`](https://relay.pulse.xernerx.com) | Fastify WebSocket relay broker routing real-time telemetry, WOL dispatches, LAN scans, and self-updates |

### 💻 Native & Headless Clients (`clients/*`)

| Client                                          | Platform / Port    | Distribution                                                 | Description                                                                                                     |
| :---------------------------------------------- | :----------------- | :----------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------- |
| **[Desktop](./clients/desktop/package.json)**   | Electron (`:4001`) | [GitHub Releases](https://github.com/Xernerx/pulse/releases) | Windows, macOS & Linux app with silent tray boot, Windows pre-login agent, wallpaper capture, WOL & LAN scanner |
| **[Mobile](./clients/mobile/package.json)**     | Expo SDK 59        | [Android APK](https://github.com/Xernerx/pulse/releases)     | React Native iOS/Android companion with local-first WOL, interactive mobile network mesh, and Cloud Sync        |
| **[Headless](./clients/headless/package.json)** | Node.js (`:4050`)  | `systemd` / Windows Task                                     | Always-on WOL bridge daemon with zero-dependency local Setup & Status Web UI (`:4050`) and remote self-update   |

### 📦 Shared Workspace Packages (`packages/*`)

| Package                                                               | Workspace Path         | Description                                                                                           |
| :-------------------------------------------------------------------- | :--------------------- | :---------------------------------------------------------------------------------------------------- |
| **[@xernerx/pulse-shared](./packages/shared/package.json)**           | `packages/shared`      | Zod schemas, pure TypeScript 102-byte Magic Packet builder, SemVer helpers, and hybrid Cloud/LAN SDK  |
| **[@xernerx/pulse-ui](./packages/ui/package.json)**                   | `packages/ui`          | Xernerx Suite Tailwind v4 design system, wallpaper `DeviceTile`, `NetworkMesh`, and `HeaderSearch`    |
| **[@xernerx/pulse-device-core](./packages/device-core/package.json)** | `packages/device-core` | Device agent, UDP WOL bridge, LAN discovery, CPU/RAM/Storage telemetry, PlayStation & Windows helpers |
| **[@xernerx/pulse-relay-core](./packages/relay-core/package.json)**   | `packages/relay-core`  | Reusable Fastify WebSocket relay core with site fingerprinting, roaming routing, and presence events  |

---

## ✨ Core Capabilities

- **Local-First with Optional Cloud Sync:** Desktop and Mobile work immediately on your LAN with local storage and zero account required. Sign in to [`pulse.xernerx.com`](https://pulse.xernerx.com) whenever you want cross-device sync and remote Wake-on-LAN over 4G/5G.
- **Wallpaper Device Tiles & Quick Actions:** Glassmorphic device cards featuring live desktop wallpaper capture, OS & network badges, live ping/CPU/RAM/Storage telemetry, context-aware Wake/Sleep/Restart/Shutdown controls, and one-click `SSH`, `VS Code`, and `RDP` launchers.
- **Interactive Multi-Site Network Mesh & Auto-Roaming:** Visualizes `PULSE CLOUD`, always-on bridges, and LAN devices across multiple sites with live flow pulses, automatic network detection (gateway MAC, Wi-Fi SSID, subnet CIDR), roaming mode, and Cloud/LAN viewer indicators.
- **PC, Server & PlayStation 3/4/5 Control:** Supports standard UDP Wake-on-LAN, Windows pre-login boot agents, PlayStation wake/standby controls, and per-device online/offline alerts.
- **Headless Bridge Web UI & Remote Self-Update:** Deploy `clients/headless` on any Linux box or mini-PC, configure it in your browser at `http://<ip>:4050`, and trigger remote self-updates directly from Cloud, Desktop, or the Network Mesh.

---

## 🚀 Quick Start & CLI Scripts

The monorepo requires **Node.js `>=20`** and **`pnpm@12.30.1`**:

```bash
# Install workspace dependencies
pnpm install

# Start Relay (:5000), Cloud (:4000), Desktop (:4001) & Mobile together
pnpm dev

# Run workspace unit tests
pnpm test

# Build shared packages and typecheck all workspaces
pnpm typecheck

# Build all packages, services, web, and desktop artifacts
pnpm build

# Interactive changeset & commit helper
pnpm commit
```

> **Optional Cloud Sync:** Copy `apps/cloud/.env.example` to `apps/cloud/.env.local` and configure `MONGODB_URI`, `JWT_SECRET`, and `RELAY_INTERNAL_SECRET`. Desktop and Mobile run fully locally without any `.env` setup.

---

## 🐳 Local Node Agents & Cloud Architecture

- **Pulse Cloud & Pulse Relay (Xernerx-Hosted):** Official [`pulse.xernerx.com`](https://pulse.xernerx.com) and `wss://relay.pulse.xernerx.com` are operated exclusively by **Xernerx Studios** under the Xernerx Studios Proprietary & SaaS License v1.3 (end-user self-hosting of Cloud & Relay is not permitted).
- **Headless Bridge (`clients/headless` `:4050`):** Self-hostable local node agent for your own LAN. Run as a lightweight Node.js service (`systemd` / Scheduled Task / Docker) and open `http://<host-ip>:4050` for one-step enrollment with Pulse Cloud, power policy controls, and live telemetry.
- **Desktop & Mobile Clients:** Work 100% locally on your LAN with zero account required, or optionally link to official Pulse Cloud for remote wake and cross-device sync.

---

## 🎨 Brand Assets (`brand/`)

| Asset           | Files                                                                       | Usage                                                        |
| :-------------- | :-------------------------------------------------------------------------- | :----------------------------------------------------------- |
| **App Icon**    | [`brand/icon.png`](./brand/icon.png) · [`brand/icon.svg`](./brand/icon.svg) | Desktop window/tray icon, favicon, iOS & Android app icon    |
| **Emblem Logo** | [`brand/logo.png`](./brand/logo.png) · [`brand/logo.svg`](./brand/logo.svg) | Splash screen, square press/logo card, adaptive vector crest |
| **Hero Banner** | [`brand/banner.png`](./brand/banner.png)                                    | README header, OpenGraph social preview, press kit           |

---

## 🛠️ Architecture & Principles

- **Local-First & Zero Coupling:** Direct UDP/LAN operations run locally on Desktop, Mobile, and Headless nodes, while remote commands flow over typed REST (`/api/*`) and authenticated WebSocket relay sessions (`@xernerx/pulse-relay-core`).
- **Modern Round Glassmorphism Pop:** Shares the Xernerx Suite Tailwind CSS v4 visual language (`@xernerx/pulse-ui`) with frameless desktop chrome, translucent glass cards, automatic system dark/light theming, and inline `Ctrl + K` search.
- **Bilingual Localization (`i18n`):** Built-in English and Dutch (`en` / `nl`) dictionaries across Desktop, Cloud Web, and Mobile.
- **Automated Releases:** Changeset-driven GitHub Actions pipelines publish cross-platform Desktop installers (`.exe`, `.dmg`, `.AppImage`) and Android `.apk` builds directly to [GitHub Releases](https://github.com/Xernerx/pulse/releases).

---

## 📄 License & Legal Policies

All software, code, branding, and materials contained within this repository are the exclusive property of **Xernerx Studios** or its licensors, governed by the **[Xernerx Studios Proprietary & SaaS License v1.3](https://xernerx.com/license)**. Unauthorized reproduction, distribution, or commercial exploitation is strictly prohibited. See [`LICENSE`](./LICENSE) for full terms.

- **Terms of Service:** [https://xernerx.com/terms](https://xernerx.com/terms)
- **Privacy Policy:** [https://xernerx.com/privacy](https://xernerx.com/privacy)
- **Cookie & Client Storage Policy:** [https://xernerx.com/cookies](https://xernerx.com/cookies)
- **Security Architecture:** [https://xernerx.com/security](https://xernerx.com/security)
- **Internal Developer Policy:** [https://xernerx.com/developer-policy](https://xernerx.com/developer-policy)
