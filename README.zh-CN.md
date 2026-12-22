<div align="center">

# ArbitrageOS · `arb-console`

**物理双端隔离的企业级量化集群治理控制台（`@arb/admin`）与零特权实时观察台（`@arb/desk`）**

[![arb-console-ci](https://github.com/dhlyf666666/arb-console/actions/workflows/ci.yml/badge.svg)](https://github.com/dhlyf666666/arb-console/actions/workflows/ci.yml)
![Version](https://img.shields.io/badge/version-1.0.0-1d4ed8)
![React](https://img.shields.io/badge/React_19_+_TypeScript_5.7-3178C6)
![Bundler](https://img.shields.io/badge/Vite_6.2_+_Vitest_3-7c3aed)
![Security](https://img.shields.io/badge/auth-Passkey_ES256_+_TOTP-0f766e)
![Bundle Audit](https://img.shields.io/badge/desk_bundle-zero--admin_verified-4f46e5)
[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-dc2626)](./LICENSE)

**[English](./README.md)** · **简体中文** · **[Rust 核心引擎 (`arb-engine`)](https://github.com/dhlyf666666/arb-engine)**

</div>

---

## 目录

1. [项目概览与威胁模型](#1-项目概览与威胁模型)
2. [架构拓扑、技术栈与子包矩阵](#2-架构拓扑技术栈与子包矩阵)
3. [双端能力与权限边界矩阵（`@arb/admin` vs `@arb/desk`）](#3-双端能力与权限边界矩阵arbadmin-vs-arbdesk)
4. [定点精度算术、高频 WS 与 Fail-Closed 前端工程](#4-定点精度算术高频-ws-与-fail-closed-前端工程)
5. [仓库目录结构](#5-仓库目录结构)
6. [本地开发与运行时配置手册](#6-本地开发与运行时配置手册)
7. [可复现验证与编译产物零越权审计](#7-可复现验证与编译产物零越权审计)
8. [Vercel 双项目 Monorepo 自动构建配置](#8-vercel-双项目-monorepo-自动构建配置)
9. [贡献指南](#9-贡献指南)
10. [许可证协议](#10-许可证协议)

---

## 1. 项目概览与威胁模型

**`arb-console`** 是 ArbitrageOS 的纯 TypeScript 前端 Monorepo 工作区。传统交易后台习惯将管理功能与观察功能打包进同一个 SPA，仅靠前端 `if (user.isAdmin)` 隐藏按钮——这会导致内部 `/api/admin/*` 接口路径、写操作数据结构与密钥金库流程暴露在每个只读观察者的浏览器产物中。

`arb-console` 从**构建产物层**与**后端网关层**双重实施**物理级权限分离**：

- **`@arb/admin`（`apps/admin`）**：企业级集群治理控制台，仅对接 `arb-control-plane (:8080)`，支持 **ES256 WebAuthn Passkey 硬件通行密钥 + RFC 6238 TOTP**、4 角色 RBAC、CAS 乐观锁配置变更与二次确认 Kill-Switch 熔断开关。
- **`@arb/desk`（`apps/desk`）**：**物理只读**实时观察台，仅对接只读网关 `arb-desk-api (:8081)` 消费白名单 `DeskPublicReadModel`。CI 会同时扫描 `apps/desk/src` 源码与生产编译产物 `apps/desk/dist/assets/*.js`，确定性证明其中**零 `/api/admin` 路由、零金库弹窗代码、零写操作处理器、零 `?desk_api=` URL 劫持入口**。
- **`@arb/web-core`（`packages/web-core`）**：严格零管理特权的共享基础包，封装 Apple HIG 语义设计令牌（深浅色一致）、中英双语 i18n、WebAuthn 编解码、`BigInt` 定点双腿对账算术、策略规范与记录分组引擎。

---

## 2. 架构拓扑、技术栈与子包矩阵

### 2.1 物理双端 SPA 隔离与编译期产物审计流

```mermaid
flowchart LR
    CORE["@arb/web-core (packages/web-core)\nApple HIG 令牌 · 中英双语 i18n\nBigInt 定点算术 · 策略规范\n(零管理接口)"]
    ADMIN["@arb/admin (apps/admin :3000)\n企业级集群治理 SPA\nPasskey ES256 · TOTP · RBAC · 金库"]
    DESK["@arb/desk (apps/desk :3001)\n物理只读观察台 SPA\nCI 扫描验证 dist/*.js 零管理代码"]
    RC["scripts/write-runtime-config.mjs\n构建后生成 dist/runtime-config.js\n(no-store · 观察端强制 readOnly: true)"]
    CP["arb-control-plane (:8080)\n金库 · RBAC · 租约调度 · Kill-Switch"]
    DGW["arb-desk-api (:8081)\n只读白名单 DeskPublicReadModel"]

    CORE --> ADMIN
    CORE --> DESK
    ADMIN --> RC
    DESK --> RC
    ADMIN -- "HTTPS / WSS (鉴权治理通道)" --> CP
    DESK -- "HTTPS / WSS (只读遥测通道)" --> DGW
```

### 2.2 工作区子包与生产环境矩阵

| 子包路径 | 包名 | 职责定位 | 对接后端网关 | 生产环境域名 |
| --- | --- | --- | :---: | --- |
| `packages/web-core` | `@arb/web-core` | 零特权共享基础层：Apple HIG 设计令牌、中英双语 i18n、WebAuthn 编解码、`BigInt` 双腿精确对账算术、策略元数据与记录分组 | 无（纯前端） | 静态内联编译进双端 SPA |
| `apps/admin` | `@arb/admin` | 企业级集群治理控制台（RBAC、Passkey + TOTP、密钥金库、策略启停、CAS 规则与 Kill-Switch） | `arb-control-plane` (`:8080`) | https://arb-admin-virid.vercel.app |
| `apps/desk` | `@arb/desk` | **物理只读**实时观察台（实时净值瀑布、双腿敞口、6 交易所账本核对、信号衰减与延迟分位） | `arb-desk-api` (`:8081`) | https://arb-desk-cyan.vercel.app |

### 2.3 技术栈清单

| 层级 | 技术选型 | 版本 | 职责 |
| --- | --- | :---: | --- |
| UI 框架 | React + React DOM | `19.0` | 并发渲染与严格 TypeScript 组件契约 |
| 类型系统 | TypeScript | `5.7` | 共享 `tsconfig.base.json`，生产构建前强制 `tsc --noEmit` |
| 构建工具 | Vite | `6.2` | 高速本地热更新（`:3000` / `:3001`）与 Tree-Shaking 生产打包 |
| 状态管理 | Zustand | `5.0` | 轻量切片状态库，配合 `requestAnimationFrame` 合并高频 WS 推送 |
| 虚拟滚动 | `@tanstack/react-virtual` | `3.13` | 60 FPS 有界容器虚拟化，流畅渲染 400+ 行盘口与成交明细 |
| 测试与审计 | Vitest + Testing Library + jsdom | `3.x` | 管理端 49 项契约测试 + 观察端 16 项源码及 `dist/` 产物零越权审计 |

---

## 3. 双端能力与权限边界矩阵（`@arb/admin` vs `@arb/desk`）

| 功能域 | `@arb/admin` | `@arb/desk` | 安全与物理隔离说明 |
| --- | :---: | :---: | --- |
| 实时净值、`PAPER`/`LIVE` 运行态与 HLP 金库遥测 | 支持 | 支持 | 观察端仅消费白名单 `DeskPublicReadModel` |
| 6 交易所实盘账本与现货/永续双腿敞口对账 | 支持 | 支持 | 全链路采用 `BigInt` 定点精确算术 |
| 7 维度策略执行明细表与跨分页币对搜索 | 支持 | 支持 | 覆盖单腿实仓、对冲持仓、现货余额与候选差价 |
| `50ms` 信号衰减、策略胜率与手续费归因详情 | 支持 | 支持 | 零已平仓样本时 Fail-Closed 展示空态，不伪造胜率 |
| 400+ 行虚拟滚动盘口与成交账本 | 支持 | 支持 | `DeskVirtualTableBody` 有界滚动容器 |
| ES256 WebAuthn Passkey + RFC 6238 TOTP 认证 | 支持 | 仅观察端 TOTP | `localStorage` 零明文令牌；切源自动清空会话 |
| 交易所 API 密钥金库与脱敏凭据治理 | 支持 | **物理不存在** | `@arb/desk` 构建产物中零金库组件与处理器 |
| 全局 Kill-Switch 熔断开关（触发 / 复位） | 支持 | **物理不存在** | 管理端强制 `ConfirmActionModal` 二次确认 |
| CAS 乐观锁策略 / 账户 / 规则增删改与启停 | 支持 | **物理不存在** | 管理端防并发覆盖写入 |
| 平仓并停止策略（交易所确认空仓后放行） | 支持 | **物理不存在** | 未获权威空仓确认时 Fail-Closed 报错 |
| Worker 节点摘流、区域亲和绑定与分片治理 | 支持 | **物理不存在** | 仅控制面可用 |
| RCU TOML 配置热回滚与 Parquet 回测控制台 | 支持 | **物理不存在** | `@arb/desk` `dist/assets/*.js` 中零 `/api/admin/*` 字面量 |

---

## 4. 定点精度算术、高频 WS 与 Fail-Closed 前端工程

- **`BigInt` 定点双腿对账守恒（`packages/web-core`）**：现货与永续双腿净敞口、已实现现金账本汇总以及负值爆仓安全距离置顶均基于 `BigInt` 定点整数运算，彻底消除 JavaScript IEEE-754 浮点舍入漂移。
- **单帧 `requestAnimationFrame` 多切片 WS 合并**：按视图作用域订阅（`{ op: "subscribe", view }`）并在单个 `16ms` 帧内无损合并多个不同的 `_partial` 增量切片，辅以单调快照序号守卫防止乱序回退。
- **Fail-Closed `6,000ms` WS 陈旧看门狗**：一旦 WebSocket 断流超过 `6,000ms` 或风控状态尚未同步，界面立即切换为明确降级告警态，严禁把冻结仓位或过期脱锚检测误报为健康实盘。
- **防源站劫持与会话卫生**：
  - 严格忽略 `?desk_api=` URL 查询参数注入，并对所有 API 源地址执行白名单格式校验；
  - `localStorage` 零持久明文 Token，切换后端源地址立即清空内存与会话状态；
  - 生产站点通过 `vercel.json` 强制下发 `HSTS`、`CSP`、`X-Frame-Options: DENY`、`X-Content-Type-Options: nosniff`、`Referrer-Policy` 及 `runtime-config.js` 的 `Cache-Control: no-store` 禁缓存头。
- **Apple HIG 双语设计体系**：语义化深浅色 CSS 令牌、金融表格等宽数字对齐（`tabular-nums`）以及完整的中英文 i18n 词典。

---

## 5. 仓库目录结构

```text
arb-console/
├── package.json                       # npm workspace 根配置（scripts: test, build）
├── pnpm-workspace.yaml                # 工作区子包声明
├── tsconfig.base.json                 # 共享严格 TypeScript 编译配置
├── .github/workflows/ci.yml           # 零密钥门禁 + 双端构建 + 管理端 49 项与观察端 16 项产物审计
├── packages/
│   └── web-core/                      # @arb/web-core — 零管理特权共享基础层
│       └── src/
│           ├── types/                 # 共享公开领域 DTO 类型（零管理写操作类型）
│           ├── config/                # 策略元数据规范与格式化常量
│           ├── utils/                 # BigInt 双腿对账算术、WebAuthn 编解码、格式化器
│           ├── styles/                # Apple HIG 深浅色语义设计令牌
│           ├── i18n/                  # 完整中英双语翻译词典
│           └── components/            # 共享只读基础组件与策略记录分组视图
└── apps/
    ├── admin/                         # @arb/admin — 企业级集群治理控制台（:3000 -> :8080）
    │   ├── .env.example               # 本地管理端后端源地址模板
    │   ├── vite.config.ts             # Vite 构建与 Vitest 配置
    │   ├── vercel.json                # 生产 CSP / HSTS / no-store 安全头与 SPA 路由重写
    │   ├── scripts/write-runtime-config.mjs  # 生成 dist/runtime-config.js（及可选 AASA 文件）
    │   ├── src/{api,components,config,pages,store,types,utils}/
    │   └── test/                      # 5 个测试套件（49 项测试）：admin、backtest、ledgerNavigation、strategyRecordsPage、strategyTotals
    └── desk/                          # @arb/desk — 物理只读实时观察台（:3001 -> :8081）
        ├── .env.example               # 本地观察端只读网关地址模板
        ├── vite.config.ts             # Vite 构建与 Vitest 配置
        ├── vercel.json                # 生产 CSP / HSTS / no-store 安全头与 SPA 路由重写
        ├── scripts/write-runtime-config.mjs  # 生成含 readOnly: true 标记的 dist/runtime-config.js
        ├── src/{api,components,config,pages,store,types}/
        └── test/readonly.test.tsx     # 16 项测试：同时审计源码与编译后 dist/assets/*.js 零越权
```

---

## 6. 本地开发与运行时配置手册

### 环境要求

- **Node.js**：`>= 22`（与 CI 保持一致）
- **后端服务**：已启动 [`arb-engine`](https://github.com/dhlyf666666/arb-engine) 的 `arb-control-plane`（`:8080`）与 `arb-desk-api`（`:8081`）

### 安装依赖与启动双端开发服务器

```bash
git clone https://github.com/dhlyf666666/arb-console.git
cd arb-console
npm install

# 终端 1：启动企业治理控制台（http://localhost:3000）
npm --workspace @arb/admin run dev

# 终端 2：启动物理只读观察台（http://localhost:3001）
npm --workspace @arb/desk run dev
```

### 根目录快捷脚本

```bash
npm test      # 依次运行 @arb/admin（49 项）与 @arb/desk（16 项）测试
npm run build # 对双端执行 tsc --noEmit、vite build 与 write-runtime-config.mjs
```

### 构建期与运行时环境变量

双端在 `vite build` 之后均会执行 `scripts/write-runtime-config.mjs` 生成 `dist/runtime-config.js`（注入 `window.__ARB_RUNTIME_CONFIG__`），自动补全协议前缀并剥离末尾 `/api`：

| 环境变量 | 适用应用 | 说明 | 本地默认值 |
| --- | :---: | --- | --- |
| `ARB_CONTROL_PLANE_ORIGIN` / `VITE_CONTROL_PLANE_ORIGIN` / `ARB_ADMIN_API_URL` | `@arb/admin` | 上游 `arb-control-plane` 根地址（不带末尾 `/api`） | `http://127.0.0.1:8080` |
| `ARB_DESK_API_ORIGIN` / `VITE_DESK_API_ORIGIN` / `ARB_DESK_API_URL` | `@arb/desk` | 上游只读 `arb-desk-api` 根地址（不带末尾 `/api`） | `http://127.0.0.1:8081` |
| `ARB_IOS_APP_ID` | 双端（可选） | 完整 Apple `<TEAM_ID>.<BUNDLE_ID>`，用于生成通行密钥 `/.well-known/apple-app-site-association` | 未设置（跳过） |

---

## 7. 可复现验证与编译产物零越权审计

以下 4 道确定性门禁与 [`.github/workflows/ci.yml`](.github/workflows/ci.yml) 完全一致：

```bash
# 门禁 1：安装依赖并执行双端类型检查与生产构建（含 tsc --noEmit）
npm install
npm --workspace @arb/admin run build
npm --workspace @arb/desk run build

# 门禁 2：运行 @arb/admin 治理控制台契约、Passkey、RBAC 与 CAS 测试（5 套件 49 项）
npm --workspace @arb/admin test

# 门禁 3：运行 @arb/desk 源码与编译产物 dist/assets/*.js 零管理代码物理隔离审计（16 项）
npm --workspace @arb/desk run build && npm --workspace @arb/desk test

# 门禁 4：在线核验生产站点 HTTP 安全响应头与物理 readOnly: true 标记
curl -sSI https://arb-desk-cyan.vercel.app | grep -iE '^(HTTP/|strict-transport-security|content-security-policy|x-frame-options|x-content-type-options|referrer-policy):'
curl -sSi https://arb-desk-cyan.vercel.app/runtime-config.js
curl -sSI https://arb-admin-virid.vercel.app | grep -iE '^(HTTP/|strict-transport-security|content-security-policy|x-frame-options|x-content-type-options):'
```

---

## 8. Vercel 双项目 Monorepo 自动构建配置

同一 Git 仓库可绑定两个物理独立的 Vercel 项目，每次向 `main` 推送自动触发双端构建部署：

| Vercel 项目配置项 | `arb-admin` 项目 | `arb-desk` 项目 |
| --- | --- | --- |
| **Root Directory** | `apps/admin` | `apps/desk` |
| **Include source files outside Root Directory** | 开启（`true`） | 开启（`true`） |
| **Install Command** | `npm install --prefix ../..` | `npm install --prefix ../..` |
| **Build Command** | `npm run build` | `npm run build` |
| **Output Directory** | `dist` | `dist` |
| **生产环境变量** | `VITE_CONTROL_PLANE_ORIGIN` | `VITE_DESK_API_ORIGIN` |

---

## 9. 贡献指南

1. **严守物理只读隔离**：禁止向 `packages/web-core` 或 `apps/desk` 引入管理端路由、写操作载荷、金库弹窗或 `/api/admin/*` 接口——[`apps/desk/test/readonly.test.tsx`](apps/desk/test/readonly.test.tsx) 会在编译产物出现任何越权符号时直接阻断 CI。
2. **精确金额算术**：涉及持仓、敞口与现金账本汇总时，一律复用 `@arb/web-core` 的 `BigInt` 定点辅助函数。
3. **Fail-Closed 交互体验**：严禁把未同步、超 `6,000ms` 陈旧数据或零样本胜率渲染为健康默认值，必须显式呈现降级状态。
4. **设计令牌与双语同步**：所有 UI 组件遵循 Apple HIG 深浅色语义令牌，新增文案须同步补齐中英文 i18n 词条。

---

## 10. 许可证协议

本项目采用 **MIT + NO CLAUDE License (`MITNC-1.0`)**（`SPDX-License-Identifier: LicenseRef-MITNC-1.0`）源码可用许可证发布——对除 Anthropic, PBC 及其关联方、爬虫、训练/评测管线与 Claude 系列模型/产品以外的所有个人与组织授予 MIT 式宽松许可，明确禁止 Anthropic 与 Claude 访问、抓取、训练、微调、蒸馏、评测或以任何方式使用本仓库代码与文档（详见 [`LICENSE`](./LICENSE)）。
