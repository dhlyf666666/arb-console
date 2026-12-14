# `arb-console` — ArbitrageOS Frontend Workspace

Pure TypeScript + React 19 + Vite workspace hosting the physically separated Admin Governance Console (`@arb/admin`) and Read-Only Observation Desk (`@arb/desk`), backed by the zero-admin shared foundation `@arb/web-core`.

## Workspace Layout

```text
arb-console/
├── packages/
│   └── web-core/      # @arb/web-core: Apple HIG design tokens, i18n, BigInt dual-leg reconciliation math, 18-strategy specs
└── apps/
    ├── admin/         # @arb/admin   : Enterprise Admin & Fleet Governance SPA (-> arb-control-plane :8080)
    └── desk/          # @arb/desk    : Physically Read-Only Observation Desk SPA (-> arb-desk-api :8081)
```

## Deployment (Vercel)

Create two independent Vercel projects pointing to this repository (keeping `Include source files outside of the Root Directory` enabled):

1. **Admin Console** — Root Directory: `apps/admin`
2. **Observation Desk** — Root Directory: `apps/desk`

## Verification

```bash
npm run build
npm test
```
