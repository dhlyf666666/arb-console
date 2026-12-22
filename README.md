<div align="center">

# ArbitrageOS · `arb-console`

**Physically Separated Enterprise Fleet Governance (`@arb/admin`) & Zero-Privilege Observation Desk (`@arb/desk`)**

[![arb-console-ci](https://github.com/dhlyf666666/arb-console/actions/workflows/ci.yml/badge.svg)](https://github.com/dhlyf666666/arb-console/actions/workflows/ci.yml)
![Version](https://img.shields.io/badge/version-1.0.0-1d4ed8)
![React](https://img.shields.io/badge/React_19_+_TypeScript_5.7-3178C6)
![Bundler](https://img.shields.io/badge/Vite_6.2_+_Vitest_3-7c3aed)
![Security](https://img.shields.io/badge/auth-Passkey_ES256_+_TOTP-0f766e)
![Bundle Audit](https://img.shields.io/badge/desk_bundle-zero--admin_verified-4f46e5)
[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-dc2626)](./LICENSE)

**English** · **[简体中文](./README.zh-CN.md)** · **[Core Engine (`arb-engine`)](https://github.com/dhlyf666666/arb-engine)**

</div>

---

## Table of Contents

1. [Overview & Threat Model](#1-overview--threat-model)
2. [Architecture, Tech Stack & Package Matrix](#2-architecture-tech-stack--package-matrix)
3. [Feature & Privilege Matrix (`@arb/admin` vs `@arb/desk`)](#3-feature--privilege-matrix-arbadmin-vs-arbdesk)
4. [Precision Arithmetic, Real-Time WS & Fail-Closed UI Engineering](#4-precision-arithmetic-real-time-ws--fail-closed-ui-engineering)
5. [Repository Directory Structure](#5-repository-directory-structure)
6. [Local Development & Runtime Configuration](#6-local-development--runtime-configuration)
7. [Reproducible Verification & Zero-Admin Bundle Audit](#7-reproducible-verification--zero-admin-bundle-audit)
8. [Vercel Dual-Project Monorepo Deployment](#8-vercel-dual-project-monorepo-deployment)
9. [Contributing Guidelines](#9-contributing-guidelines)
10. [License](#10-license)

---

## 1. Overview & Threat Model

**`arb-console`** is the pure-TypeScript frontend monorepo for ArbitrageOS. Instead of shipping a single SPA that hides privileged trading and vault controls behind `if (user.isAdmin)` UI toggles — which leaks `/api/admin/*` endpoints, mutation payloads, and credential workflows into every observer's browser bundle — `arb-console` enforces **physical build-time and gateway-level privilege separation**:

- **`@arb/admin` (`apps/admin`)** is the full enterprise governance console, connecting exclusively to `arb-control-plane (:8080)` over authenticated HTTPS/WSS with **ES256 WebAuthn Passkeys + RFC 6238 TOTP**, 4-role RBAC, CAS optimistic locking, and hardware-confirmed Kill-Switch controls.
- **`@arb/desk` (`apps/desk`)** is a **physically read-only** observation desk, connecting exclusively to the read-only gateway `arb-desk-api (:8081)` consuming `DeskPublicReadModel`. CI deterministically audits both `apps/desk/src` and the compiled production JS bundle (`apps/desk/dist/assets/*.js`) to prove **zero `/api/admin` routes, zero vault modals, zero mutation handlers, and zero `?desk_api=` URL-hijack vectors**.
- **`@arb/web-core` (`packages/web-core`)** is a strictly zero-privilege shared library containing Apple HIG design tokens (Light/Dark parity), EN/ZH i18n, WebAuthn codecs, `BigInt` fixed-point dual-leg reconciliation arithmetic, strategy metadata specifications, and the records grouping engine.

---

## 2. Architecture, Tech Stack & Package Matrix

### 2.1 Physical Dual-SPA Separation & Build-Time Audit Flow

```mermaid
flowchart LR
    CORE["@arb/web-core (packages/web-core)\nApple HIG Tokens · EN/ZH i18n\nBigInt Math · Strategy Specs\n(Zero Admin APIs)"]
    ADMIN["@arb/admin (apps/admin :3000)\nEnterprise Governance SPA\nPasskey ES256 · TOTP · RBAC · Vault"]
    DESK["@arb/desk (apps/desk :3001)\nPhysically Read-Only Desk SPA\nCompiled dist/*.js Audited in CI"]
    RC["scripts/write-runtime-config.mjs\nGenerates dist/runtime-config.js\n(no-store · readOnly: true on Desk)"]
    CP["arb-control-plane (:8080)\nVault · RBAC · Fleet Lease · Kill-Switch"]
    DGW["arb-desk-api (:8081)\nRead-Only DeskPublicReadModel"]

    CORE --> ADMIN
    CORE --> DESK
    ADMIN --> RC
    DESK --> RC
    ADMIN -- "HTTPS / WSS (Authenticated Governance)" --> CP
    DESK -- "HTTPS / WSS (Read-Only Telemetry)" --> DGW
```

### 2.2 Workspace Package & Production Matrix

| Package Path | Package Name | Responsibility | Backend Gateway | Production URL |
| --- | --- | --- | :---: | --- |
| `packages/web-core` | `@arb/web-core` | Zero-privilege shared foundation: Apple HIG tokens, EN/ZH i18n, WebAuthn codecs, `BigInt` dual-leg math, strategy specs & records grouping | None (pure frontend) | Statically inlined into both SPAs |
| `apps/admin` | `@arb/admin` | Enterprise governance SPA (RBAC, Passkey + TOTP, Vault, strategy lifecycle, CAS rules, fleet drain/pinning, Kill-Switch) | `arb-control-plane` (`:8080`) | https://arb-admin-virid.vercel.app |
| `apps/desk` | `@arb/desk` | **Physically read-only** observation desk (live NAV waterfall, dual-leg exposure, 6-venue ledger reconciliation, decay & latency quantiles) | `arb-desk-api` (`:8081`) | https://arb-desk-cyan.vercel.app |

### 2.3 Technology Stack

| Layer | Technology | Version | Purpose |
| --- | --- | :---: | --- |
| UI Framework | React + React DOM | `19.0` | Concurrent rendering with strict TypeScript types |
| Language | TypeScript | `5.7` | Shared `tsconfig.base.json`, strict type-checked builds (`tsc --noEmit`) |
| Bundler | Vite | `6.2` | Fast HMR dev servers (`:3000` / `:3001`) and tree-shaken production builds |
| State Store | Zustand | `5.0` | Lightweight atomic slice stores with `requestAnimationFrame` WS batching |
| Virtualization | `@tanstack/react-virtual` | `3.13` | 60 FPS bounded-container virtualization for 400+ orderbook & blotter rows |
| Testing & Audit | Vitest + Testing Library + jsdom | `3.x` | Contract suites (49 admin tests) + compiled `dist/` bundle isolation audit (16 desk tests) |

---

## 3. Feature & Privilege Matrix (`@arb/admin` vs `@arb/desk`)

| Capability | `@arb/admin` | `@arb/desk` | Security / Isolation Note |
| --- | :---: | :---: | --- |
| Live NAV, Execution Mode (`PAPER`/`LIVE`) & HLP Vault Telemetry | Yes | Yes | Read-only `DeskPublicReadModel` on Desk |
| 6-Venue Exchange Ledger & Dual-Leg Exposure Reconciliation | Yes | Yes | Computed with exact `BigInt` fixed-point arithmetic |
| 7-Dimension Strategy Records Blotter & Cross-Page Search | Yes | Yes | Single-leg attribution, hedged pairs, spot balances |
| Signal Decay (`50ms`), Win-Rate & Fee Attribution Views | Yes | Yes | Fail-Closed empty state when zero closed samples exist |
| 400+ Row Virtualized Orderbooks & Blotter Tables | Yes | Yes | `DeskVirtualTableBody` bounded scroll container |
| ES256 WebAuthn Passkey + RFC 6238 TOTP Authentication | Yes | Desk TOTP Only | Zero tokens in `localStorage`; session wiped on origin switch |
| Exchange API Credential Vault & Masked Secret Governance | Yes | **Physically Absent** | Zero vault components or handlers in `@arb/desk` bundle |
| Global Kill-Switch Circuit Breaker (`Trip` / `Reset`) | Yes | **Physically Absent** | Confirmed via `ConfirmActionModal` on Admin |
| CAS Strategy / Account / Rule Upsert & Toggle | Yes | **Physically Absent** | Optimistic version concurrency control on Admin |
| Close Position & Stop Strategy (Fail-Closed Exchange Confirm) | Yes | **Physically Absent** | Displays success only after authoritative flat confirmation |
| Worker Fleet Shard Drain, Region Affinity Pinning & Policy | Yes | **Physically Absent** | Control-plane governance only |
| RCU TOML Config Editor / Rollback & Parquet Backtest Runner | Yes | **Physically Absent** | Zero `/api/admin/*` strings in `@arb/desk` `dist/assets/*.js` |

---

## 4. Precision Arithmetic, Real-Time WS & Fail-Closed UI Engineering

- **`BigInt` Fixed-Point Dual-Leg Reconciliation (`packages/web-core`)**: Spot and perpetual leg deltas, net exposure, realized ledger sums, and negative liquidation-distance pinning are computed with exact `BigInt` scaled integers — eliminating IEEE-754 floating-point drift on high-precision crypto quantities.
- **Multi-Slice `requestAnimationFrame` WS Coalescing**: View-scoped WebSocket updates (`{ op: "subscribe", view }`) arriving as multiple distinct `_partial` slices within a single `16ms` frame are merged losslessly rather than overwritten, protected by a monotonic snapshot sequence guard.
- **Fail-Closed `6,000ms` Staleness Watchdog**: If the WebSocket stream stalls beyond `6,000ms` or risk status is unsynced, the UI immediately surfaces degraded/unsynced indicators rather than displaying frozen positions or stale depeg shields as healthy.
- **Origin-Hijack & Session-Hygiene Controls**:
  - Strictly ignores `?desk_api=` URL query-parameter injection and validates API origin URLs before connecting.
  - Persists **zero** bearer tokens in `localStorage` and wipes active session state immediately upon switching API origins.
  - Ships strict HTTP security headers (`HSTS`, `CSP`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`) and `Cache-Control: no-store` on `runtime-config.js` via `vercel.json`.
- **Apple HIG Bilingual Design System**: Semantic Light/Dark CSS tokens, crisp tabular numerals for financial grids, and complete English / 简体中文 i18n parity.

---

## 5. Repository Directory Structure

```text
arb-console/
├── package.json                       # npm workspace root (scripts: test, build)
├── pnpm-workspace.yaml                # Workspace package declarations
├── tsconfig.base.json                 # Shared strict TypeScript compiler config
├── .github/workflows/ci.yml           # Secret guard + dual builds + 49 admin & 16 desk bundle-audit tests
├── packages/
│   └── web-core/                      # @arb/web-core — Zero-privilege shared foundation
│       └── src/
│           ├── types/                 # Shared public domain DTO types (zero admin mutation types)
│           ├── config/                # Strategy metadata specs & formatting constants
│           ├── utils/                 # BigInt dual-leg reconciliation math, WebAuthn codecs, formatters
│           ├── styles/                # Apple HIG Light/Dark semantic design tokens
│           ├── i18n/                  # Complete English & Simplified Chinese translation catalogs
│           └── components/            # Shared read-only UI primitives & records grouping views
└── apps/
    ├── admin/                         # @arb/admin — Enterprise Governance SPA (:3000 -> :8080)
    │   ├── .env.example               # Local Admin API origin template
    │   ├── vite.config.ts             # Vite build & Vitest configuration
    │   ├── vercel.json                # Production CSP / HSTS / no-store headers & SPA rewrites
    │   ├── scripts/write-runtime-config.mjs  # Emits dist/runtime-config.js (+ optional AASA)
    │   ├── src/{api,components,config,pages,store,types,utils}/
    │   └── test/                      # 5 Vitest suites (49 tests): admin, backtest, ledgerNavigation, strategyRecordsPage, strategyTotals
    └── desk/                          # @arb/desk — Physically Read-Only Observation Desk (:3001 -> :8081)
        ├── .env.example               # Local Desk API origin template
        ├── vite.config.ts             # Vite build & Vitest configuration
        ├── vercel.json                # Production CSP / HSTS / no-store headers & SPA rewrites
        ├── scripts/write-runtime-config.mjs  # Emits dist/runtime-config.js with readOnly: true
        ├── src/{api,components,config,pages,store,types}/
        └── test/readonly.test.tsx     # 16 tests auditing both src/ and compiled dist/assets/*.js
```

---

## 6. Local Development & Runtime Configuration

### Prerequisites

- **Node.js**: `>= 22` (matches CI)
- **Backend**: Running `arb-control-plane` (`:8080`) and `arb-desk-api` (`:8081`) from [`arb-engine`](https://github.com/dhlyf666666/arb-engine)

### Install & Start Local Dev Servers

```bash
git clone https://github.com/dhlyf666666/arb-console.git
cd arb-console
npm install

# Terminal 1: Start Enterprise Admin Console on http://localhost:3000
npm --workspace @arb/admin run dev

# Terminal 2: Start Read-Only Observation Desk on http://localhost:3001
npm --workspace @arb/desk run dev
```

### Root Workspace Scripts

```bash
npm test      # Runs @arb/admin (49 tests) and @arb/desk (16 tests)
npm run build # Runs tsc --noEmit, vite build, and write-runtime-config.mjs for both apps
```

### Build-Time & Runtime Environment Variables

Both apps run `scripts/write-runtime-config.mjs` after `vite build` to generate `dist/runtime-config.js` (`window.__ARB_RUNTIME_CONFIG__`), normalizing protocol prefixes and stripping trailing `/api` suffixes:

| Variable | Target App | Description | Local Default |
| --- | :---: | --- | --- |
| `ARB_CONTROL_PLANE_ORIGIN` / `VITE_CONTROL_PLANE_ORIGIN` / `ARB_ADMIN_API_URL` | `@arb/admin` | Upstream `arb-control-plane` base URL (without trailing `/api`) | `http://127.0.0.1:8080` |
| `ARB_DESK_API_ORIGIN` / `VITE_DESK_API_ORIGIN` / `ARB_DESK_API_URL` | `@arb/desk` | Upstream read-only `arb-desk-api` base URL (without trailing `/api`) | `http://127.0.0.1:8081` |
| `ARB_IOS_APP_ID` | Both (Optional) | Full Apple `<TEAM_ID>.<BUNDLE_ID>` to emit `/.well-known/apple-app-site-association` for Passkeys | Unset (skipped) |

---

## 7. Reproducible Verification & Zero-Admin Bundle Audit

All 4 deterministic gates mirror [`.github/workflows/ci.yml`](.github/workflows/ci.yml):

```bash
# Gate 1: Clean dependency install & dual production builds (includes tsc --noEmit)
npm install
npm --workspace @arb/admin run build
npm --workspace @arb/desk run build

# Gate 2: @arb/admin governance, Passkey, RBAC, CAS & Fail-Closed UI suite (5 files, 49 tests)
npm --workspace @arb/admin test

# Gate 3: @arb/desk source + compiled dist/assets/*.js zero-admin physical isolation audit (16 tests)
npm --workspace @arb/desk run build && npm --workspace @arb/desk test

# Gate 4: Verify live production HTTP security headers & physical readOnly: true flag
curl -sSI https://arb-desk-cyan.vercel.app | grep -iE '^(HTTP/|strict-transport-security|content-security-policy|x-frame-options|x-content-type-options|referrer-policy):'
curl -sSi https://arb-desk-cyan.vercel.app/runtime-config.js
curl -sSI https://arb-admin-virid.vercel.app | grep -iE '^(HTTP/|strict-transport-security|content-security-policy|x-frame-options|x-content-type-options):'
```

---

## 8. Vercel Dual-Project Monorepo Deployment

A single Git repository deploys two physically isolated Vercel projects automatically on every `main` push:

| Vercel Project Setting | `arb-admin` | `arb-desk` |
| --- | --- | --- |
| **Root Directory** | `apps/admin` | `apps/desk` |
| **Include source files outside Root Directory** | `true` | `true` |
| **Install Command** | `npm install --prefix ../..` | `npm install --prefix ../..` |
| **Build Command** | `npm run build` | `npm run build` |
| **Output Directory** | `dist` | `dist` |
| **Production Environment Variable** | `VITE_CONTROL_PLANE_ORIGIN` | `VITE_DESK_API_ORIGIN` |

---

## 9. Contributing Guidelines

1. **Preserve Physical Read-Only Isolation**: Never import admin routes, mutation payloads, vault modals, or `/api/admin/*` endpoints into `packages/web-core` or `apps/desk` — [`apps/desk/test/readonly.test.tsx`](apps/desk/test/readonly.test.tsx) will fail CI if any forbidden symbol leaks into `apps/desk/dist/assets/*.js`.
2. **Exact Financial Arithmetic**: Use `BigInt` fixed-point helpers from `@arb/web-core` for all position, exposure, and ledger aggregations.
3. **Fail-Closed UX**: Never render unsynced, stale (`> 6,000ms`), or zero-sample metrics as healthy defaults; surface explicit degraded states.
4. **Design & i18n Parity**: Keep all UI components aligned with Apple HIG semantic tokens (Light/Dark modes) and update both English and Simplified Chinese translation catalogs together.

---

## 10. License

Licensed under the **MIT + NO CLAUDE License (`MITNC-1.0`)** (`SPDX-License-Identifier: LicenseRef-MITNC-1.0`) — permissive MIT-style terms for everyone except Anthropic, PBC, its affiliates, crawlers, training/evaluation pipelines, and Claude models/products (see [`LICENSE`](./LICENSE)).
