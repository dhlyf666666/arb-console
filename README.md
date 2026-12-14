# `arb-console` — ArbitrageOS Frontend Workspace

[![arb-console-ci](https://github.com/dhlyf666666/arb-console/actions/workflows/ci.yml/badge.svg)](https://github.com/dhlyf666666/arb-console/actions/workflows/ci.yml)
![Version](https://img.shields.io/badge/version-1.0.0-blue)
![TypeScript](https://img.shields.io/badge/TypeScript-React_19_%2B_Vite-3178C6)
![Vercel](https://img.shields.io/badge/Vercel-Monorepo_Auto_Deploy-black)

ArbitrageOS 纯 TypeScript + React 19 + Vite 前端 Monorepo 工作区，将**企业级集群治理控制台（`@arb/admin`）**与**物理只读实时观察台（`@arb/desk`）**拆分为两个物理隔离的独立 SPA 应用，底层共享零管理特权的基础包 `@arb/web-core`。后端核心引擎仓库见 [`dhlyf666666/arb-engine`](https://github.com/dhlyf666666/arb-engine)。

---

## 1. 在线生产环境与仓库拓扑

| 子包路径 | 包名 | 职责定位 | 对接后端网关 | Vercel 生产环境域名 |
| --- | --- | --- | --- | --- |
| `packages/web-core` | `@arb/web-core` | 零管理特权共享基础层：Apple HIG 设计令牌、中英双语 i18n、WebAuthn 编解码、`BigInt` 双腿精确对账算术、18 策略元数据规范 | —（纯前端无网络副作用） | 随双端构建静态内联编译 |
| `apps/admin` | `@arb/admin` | 企业级集群治理控制台（RBAC、TOTP + ES256 Passkey 硬件密钥、交易所密钥金库、策略启停与风控参数治理） | `arb-control-plane` (`:8080`) | https://arb-admin-virid.vercel.app |
| `apps/desk` | `@arb/desk` | **物理只读**实时观察台（实时净值瀑布、双腿敞口对账、6 交易所账本核对、信号衰减与延迟分位监控） | `arb-desk-api` (`:8081`) | https://arb-desk-cyan.vercel.app |

```mermaid
flowchart LR
    CORE["@arb/web-core<br/>HIG Tokens · i18n · BigInt Math<br/>18-Strategy Specs (Zero Admin APIs)"]
    ADMIN["@arb/admin (apps/admin)<br/>Enterprise Governance SPA"]
    DESK["@arb/desk (apps/desk)<br/>Physically Read-Only Desk SPA"]
    CP["arb-control-plane (:8080)<br/>RBAC · Passkey · Vault · Fleet"]
    DGW["arb-desk-api (:8081)<br/>Read-Only DeskPublicReadModel"]

    CORE --> ADMIN
    CORE --> DESK
    ADMIN -- "HTTPS / WSS (Authenticated Governance)" --> CP
    DESK -- "HTTPS / WSS (Read-Only Telemetry)" --> DGW
```

---

## 2. 工程构建与只读安全隔离验证指南（Reproducible Verification）

克隆仓库后（需 Node.js `>= 22`），可在本地逐项执行以下 **4 道确定性验证门禁**（与 [`.github/workflows/ci.yml`](.github/workflows/ci.yml) 完全一致）：

### 验证 1：Monorepo 依赖安装与双端生产构建验证

```bash
npm install
npm --workspace @arb/admin run build
npm --workspace @arb/desk run build
```

### 验证 2：`@arb/admin` 治理控制台契约与安全交互测试（17 项测试）

验证 WebAuthn `publicKey` 编解码、TOTP 二次校验、运行时 `window.__ARB_RUNTIME_CONFIG__` 源地址白名单校验、18 策略部署参数校验与双腿对账界面一致性：

```bash
npm --workspace @arb/admin test
```

### 验证 3：`@arb/desk` 物理只读源码及编译产物（`dist/`）零越权审计（11 项测试）

[`apps/desk/test/readonly.test.tsx`](apps/desk/test/readonly.test.tsx) 会同时扫描 `apps/desk/src` 全部源码以及 `apps/desk/dist/assets/*.js` 生产打包产物，确定性证明只读观察台**在物理打包层面不存在任何写接口与密钥管理代码**：

```bash
npm --workspace @arb/desk run build && npm --workspace @arb/desk test
```

审计覆盖的核心不变量：
- **编译产物零管理路由与零写操作审计**：生产 JS Bundle 中零 `/api/admin` 治理路由、零金库密钥录入弹窗/处理器、零 `?desk_api=` URL 劫持，除只读观察会话认证外零控制面写接口调用。
- **高频 WS 帧合并与断线陈旧保护**：`DESK_WS_FRAME_STALE_TIMEOUT_MS` 超时降级提示与乱序帧单调保护，严禁静默展示过期盘口或仓位。
- **`BigInt` 精确十进制双腿对账守恒**：多交易所正反向头寸净敞口、爆仓安全距离与已实现现金账本核算零浮点误差。

### 验证 4：在线 Vercel 部署安全响应头与运行时只读标记验证

可直接通过 `curl` 验证线上生产站点下发的 HTTP 安全响应头（`HSTS`、`CSP`、`X-Frame-Options: DENY`）与运行时无缓存配置：

```bash
# 1) 验证只读观察台 CSP、HSTS 与防点击劫持响应头
curl -sSI https://arb-desk-cyan.vercel.app | grep -iE '^(HTTP/|strict-transport-security|content-security-policy|x-frame-options|x-content-type-options|referrer-policy):'

# 2) 验证运行时配置文件禁缓存头（no-store）与 readOnly: true 物理标记
curl -sSi https://arb-desk-cyan.vercel.app/runtime-config.js

# 3) 验证管理控制台生产站点安全响应头
curl -sSI https://arb-admin-virid.vercel.app | grep -iE '^(HTTP/|strict-transport-security|content-security-policy|x-frame-options|x-content-type-options):'
```

---

## 3. Vercel Git 自动构建配置规范

本仓库支持通过同一 GitHub 仓库绑定两个独立的 Vercel 项目，每次向 `main` 分支提交代码自动触发双端构建更新：

| 配置项 | `arb-admin` 项目 | `arb-desk` 项目 |
| --- | --- | --- |
| **Root Directory** | `apps/admin` | `apps/desk` |
| **Include source files outside of the Root Directory** | 开启（`true`） | 开启（`true`） |
| **Install Command** | `npm install --prefix ../..` | `npm install --prefix ../..` |
| **Build Command** | `npm run build` | `npm run build` |
| **Output Directory** | `dist` | `dist` |
| **生产环境变量** | `VITE_CONTROL_PLANE_ORIGIN` | `VITE_DESK_API_ORIGIN` |
