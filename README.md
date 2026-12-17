<div align="center">

# ArbitrageOS · `arb-console`

**Physically Separated Enterprise Fleet Governance (`@arb/admin`) & Zero-Privilege Observation Desk (`@arb/desk`)**  
*物理双端隔离的企业级量化治理控制台与零特权实时观察台*

[![arb-console-ci](https://github.com/dhlyf666666/arb-console/actions/workflows/ci.yml/badge.svg)](https://github.com/dhlyf666666/arb-console/actions/workflows/ci.yml)
![Version](https://img.shields.io/badge/version-1.0.0-1d4ed8)
![Stack](https://img.shields.io/badge/React_19_+_TypeScript_+_Vite-3178C6)
![Security](https://img.shields.io/badge/auth-Passkey_ES256_+_TOTP-0f766e)
![Audit](https://img.shields.io/badge/bundle_audit-zero--admin_desk_verified-4f46e5)
![Vercel](https://img.shields.io/badge/deploy-Vercel_Monorepo-111827)

**[English](#-english-documentation)** · **[简体中文](#-中文文档)** · **[Dual-SPA Isolation](#dual-spa-physical-isolation)** · **[Bundle Audit](#reproducible-verification--bundle-audit)** · **[Core Engine (`arb-engine`)](https://github.com/dhlyf666666/arb-engine)**

</div>

---

## 🌐 English Documentation

### Why Physical Dual-SPA Separation?

Most trading frontends hide administrative controls behind `if (user.isAdmin)` inside a single JavaScript bundle — exposing internal `/api/admin/*` endpoints, vault workflows, and mutation schemas to every read-only browser session.

**`arb-console`** enforces **physical build-time and gateway-level separation** across a pure TypeScript + React 19 + Vite monorepo:

- **`@arb/admin` (`apps/admin`)** — Full enterprise governance SPA speaking exclusively to `arb-control-plane (:8080)` with **ES256 WebAuthn Passkeys + RFC 6238 TOTP**, 4-role RBAC, CAS optimistic locking, hardware-confirmed Kill-Switch circuit breaker, fleet shard draining/pinning, and RCU TOML config rollback.
- **`@arb/desk` (`apps/desk`)** — **Physically read-only** real-time observation desk speaking exclusively to `arb-desk-api (:8081)` over `DeskPublicReadModel`. Its compiled production bundle (`apps/desk/dist/assets/*.js`) is deterministically audited in CI to contain **zero `/api/admin` routes, zero mutation handlers, zero vault modals, and zero `?desk_api=` origin-hijack vectors**.
- **`@arb/web-core` (`packages/web-core`)** — Zero-privilege shared foundation: Apple HIG semantic design tokens (Light/Dark parity), bilingual EN/ZH i18n, **`BigInt` fixed-point dual-leg reconciliation math** (zero IEEE-754 float drift), WebAuthn codecs, strategy specifications, and records grouping engine.

---

### Dual-SPA Physical Isolation

```mermaid
flowchart LR
    CORE["@arb/web-core (packages/web-core)\nApple HIG Tokens · EN/ZH i18n · BigInt Math\nStrategy Specs (Zero Admin APIs)"]
    ADMIN["@arb/admin (apps/admin)\nEnterprise Governance SPA\nPasskey ES256 · TOTP · RBAC · Vault"]
    DESK["@arb/desk (apps/desk)\nPhysically Read-Only Desk SPA\nZero Admin Routes in dist/*.js"]
    CP["arb-control-plane (:8080)\nRBAC · Vault · Fleet Lease · Kill-Switch"]
    DGW["arb-desk-api (:8081)\nRead-Only DeskPublicReadModel"]

    CORE --> ADMIN
    CORE --> DESK
    ADMIN -- "HTTPS / WSS (Authenticated Governance)" --> CP
    DESK -- "HTTPS / WSS (Read-Only Telemetry)" --> DGW
```

#### Workspace & Production Topology

| Package Path | Package | Responsibility | Backend Gateway | Production URL |
| --- | --- | --- | --- | --- |
| `packages/web-core` | `@arb/web-core` | Zero-privilege shared core: Apple HIG tokens, EN/ZH i18n, WebAuthn codecs, `BigInt` exact dual-leg reconciliation math, strategy metadata & records grouping | None (pure frontend) | Statically bundled into both SPAs |
| `apps/admin` | `@arb/admin` | Enterprise fleet & risk governance console (RBAC, Passkey + TOTP, credential vault, strategy lifecycle, CAS config & Kill-Switch) | `arb-control-plane` (`:8080`) | https://arb-admin-virid.vercel.app |
| `apps/desk` | `@arb/desk` | **Physically read-only** observation desk (live NAV waterfall, dual-leg exposure & 6-venue ledger reconciliation, signal decay & latency quantiles) | `arb-desk-api` (`:8081`) | https://arb-desk-cyan.vercel.app |

---

### Frontend Engineering Highlights

| Capability | Design Guarantee |
| --- | --- |
| **Fail-Closed Real-Time Telemetry** | Multi-slice `_partial` WebSocket frames are coalesced per `requestAnimationFrame` with monotonic sequence guards and a **`6,000ms` staleness watchdog** — degraded or frozen streams immediately surface Fail-Closed warnings instead of rendering stale positions as healthy. |
| **`BigInt` Fixed-Point Reconciliation** | Spot/Perp dual-leg net exposure, liquidation distance pinning, and realized cash ledger totals are computed in exact `BigInt` fixed-point arithmetic — eliminating JavaScript floating-point rounding drift. |
| **Zero-Token `localStorage` Hygiene** | Zero bearer tokens persisted in `localStorage`; switching API origins immediately purges active session state; strict `CSP`, `HSTS`, `X-Frame-Options: DENY`, and `Cache-Control: no-store` runtime config headers enforced on production deployments. |
| **60 FPS Virtualized Tables** | Bounded-container virtualization (`DeskVirtualTableBody`) smoothly renders 400+ live orderbook, position, and execution blotter rows without DOM bloat. |

---

### Reproducible Verification & Bundle Audit

All 4 deterministic gates mirror [`.github/workflows/ci.yml`](.github/workflows/ci.yml) (requires Node.js `>= 22`):

#### Gate 1 — Monorepo Install & Dual Production Builds

```bash
npm install
npm --workspace @arb/admin run build
npm --workspace @arb/desk run build
```

#### Gate 2 — `@arb/admin` Governance, Passkey, RBAC & CAS Contract Suite (49 Tests)

Verifies WebAuthn `publicKey` codecs, TOTP second-factor flows, `window.__ARB_RUNTIME_CONFIG__` origin allowlists, Kill-Switch & CAS optimistic locking, Fail-Closed close-and-stop confirmation, and zero-token `localStorage` isolation:

```bash
npm --workspace @arb/admin test
```

#### Gate 3 — `@arb/desk` Compiled `dist/` Zero-Admin Physical Isolation Audit (16 Tests)

[`apps/desk/test/readonly.test.tsx`](apps/desk/test/readonly.test.tsx) scans both `apps/desk/src` and the compiled production bundle `apps/desk/dist/assets/*.js` to deterministically prove zero `/api/admin` routes, zero vault handlers, zero `?desk_api=` URL hijacks, `6,000ms` WS staleness enforcement, and `BigInt` dual-leg math fidelity:

```bash
npm --workspace @arb/desk run build && npm --workspace @arb/desk test
```

#### Gate 4 — Live Production Security Headers & `readOnly: true` Check

```bash
# 1) Verify Desk CSP, HSTS, and clickjacking protection headers
curl -sSI https://arb-desk-cyan.vercel.app | grep -iE '^(HTTP/|strict-transport-security|content-security-policy|x-frame-options|x-content-type-options|referrer-policy):'

# 2) Verify no-store runtime config and physical readOnly: true flag
curl -sSi https://arb-desk-cyan.vercel.app/runtime-config.js

# 3) Verify Admin production security headers
curl -sSI https://arb-admin-virid.vercel.app | grep -iE '^(HTTP/|strict-transport-security|content-security-policy|x-frame-options|x-content-type-options):'
```

---

### Vercel Dual-Project Monorepo Build Matrix

| Setting | `arb-admin` Project | `arb-desk` Project |
| --- | --- | --- |
| **Root Directory** | `apps/admin` | `apps/desk` |
| **Include source files outside Root Directory** | `true` | `true` |
| **Install Command** | `npm install --prefix ../..` | `npm install --prefix ../..` |
| **Build Command** | `npm run build` | `npm run build` |
| **Output Directory** | `dist` | `dist` |
| **Production Environment Variable** | `VITE_CONTROL_PLANE_ORIGIN` | `VITE_DESK_API_ORIGIN` |

---

## 🇨🇳 中文文档

### 为什么采用「物理双端 SPA 隔离」？

传统交易前端通常把管理界面和观察界面打包在同一个 JS Bundle 中，仅靠 `if (user.isAdmin)` 隐藏按钮——这会导致内部 `/api/admin/*` 接口路径、密钥金库流程与写操作契约暴露在每一个只读观察者的浏览器产物里。

**`arb-console`** 基于纯 TypeScript + React 19 + Vite Monorepo，从构建产物与后端网关两层实施**物理级权限分离**：

- **企业级集群治理控制台（`@arb/admin` · `apps/admin`）**：对接 `arb-control-plane (:8080)`，集成 **ES256 WebAuthn Passkey 硬件通行密钥 + RFC 6238 TOTP**、4 角色 RBAC、CAS 乐观锁配置治理、熔断 Kill-Switch、Worker 分片摘流/亲和调度与 RCU TOML 热回滚。
- **物理只读实时观察台（`@arb/desk` · `apps/desk`）**：仅对接 `arb-desk-api (:8081)` 消费只读白名单 `DeskPublicReadModel`。CI 会对编译后的生产包（`apps/desk/dist/assets/*.js`）执行确定性源码与产物扫描，证明**零 `/api/admin` 路由、零写操作处理器、零金库弹窗代码、零 `?desk_api=` URL 劫持入口**。
- **零特权共享基础层（`@arb/web-core` · `packages/web-core`）**：提供 Apple HIG 语义设计令牌（深浅色一致）、中英双语 i18n、**`BigInt` 定点精确双腿对账算术**（彻底消除 JS 浮点误差）、WebAuthn 编解码、策略规范与记录分组引擎。

---

### 前端工程与安全亮点

| 维度 | 核心工程保证 |
| --- | --- |
| **Fail-Closed 实时遥测与陈旧保护** | 单帧 `requestAnimationFrame` 内合并多片 `_partial` WebSocket 增量，配合单调序列守卫与 **`6,000ms` WS 陈旧看门狗**；行情或状态断流时立即显式告警降级，严禁把冻结仓位静默展示为健康实盘。 |
| **`BigInt` 精确双腿对账守恒** | 现货/合约双腿净敞口、负值爆仓安全距离置顶与 6 交易所实盘现金账本汇总全部采用 `BigInt` 定点运算，杜绝浮点漂移。 |
| **零 `localStorage` 令牌与切源清零** | `localStorage` 零持久明文令牌；切换 API 源站自动清空会话状态；生产站点强制下发 `HSTS`、`CSP`、`X-Frame-Options: DENY` 与 `runtime-config.js` 禁缓存（`no-store`）响应头。 |
| **60 FPS 虚拟滚动盘口与账本** | 有界滚动容器虚拟化（`DeskVirtualTableBody`），流畅渲染 400+ 行实时盘口、持仓与成交明细。 |

---

### 可复现构建与编译产物只读审计（4 道门禁）

需 Node.js `>= 22`，与 [`.github/workflows/ci.yml`](.github/workflows/ci.yml) 完全同源：

```bash
# 1) 安装 Monorepo 依赖并执行双端生产构建
npm install
npm --workspace @arb/admin run build
npm --workspace @arb/desk run build

# 2) 运行 @arb/admin 治理控制台契约与安全交互测试（5 套件 49 项测试）
npm --workspace @arb/admin test

# 3) 运行 @arb/desk 源码与 dist/ 生产产物零越权物理隔离审计（16 项测试）
npm --workspace @arb/desk run build && npm --workspace @arb/desk test

# 4) 验证线上 Vercel 生产站点安全响应头与只读标记
curl -sSI https://arb-desk-cyan.vercel.app | grep -iE '^(HTTP/|strict-transport-security|content-security-policy|x-frame-options|x-content-type-options|referrer-policy):'
curl -sSi https://arb-desk-cyan.vercel.app/runtime-config.js
```

---

### Vercel 双项目自动构建配置

| 配置项 | `arb-admin` 项目 | `arb-desk` 项目 |
| --- | --- | --- |
| **Root Directory** | `apps/admin` | `apps/desk` |
| **Include source files outside Root Directory** | 开启（`true`） | 开启（`true`） |
| **Install Command** | `npm install --prefix ../..` | `npm install --prefix ../..` |
| **Build Command** | `npm run build` | `npm run build` |
| **Output Directory** | `dist` | `dist` |
| **生产环境变量** | `VITE_CONTROL_PLANE_ORIGIN` | `VITE_DESK_API_ORIGIN` |
