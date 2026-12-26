# KerfLock — Instant DXF / SVG / STL Laser Nesting, DFM & Margin-Floor Quoting on AWS Amplify Gen 3

Built for the **AWS Amplify your Ideas Competition** (`#commercial-potential`) using the **AWS Agent Toolkit `aws-amplify` skill** (`.agents/skills/aws-amplify/`, documented in [`docs/agent-toolkit-proof.md`](./docs/agent-toolkit-proof.md)).

- **Live AWS Amplify Gen 3 Production App:** https://kerflock.amplify.app *(DeploymentID `7tmiecnqnf`, `eu-north-1`, built in `7.6s`, deployed in `1.6s`)*
- **Demo Video (1:51, YouTube):** https://youtu.be/PvyITHlVh0I
- **Agent Toolkit Skill Proof:** [`docs/agent-toolkit-proof.md`](./docs/agent-toolkit-proof.md)

![KerfLock Blueprint, Guillotine Sheet Nesting & Margin-Floor Quoting](./docs/kerflock_cover.png)

![KerfLock Fiber-Laser Pierce Blowback DFM Hazard Detection](./docs/kerflock_blowback_dfm.png)

Small 2-to-15-person laser-cutting, waterjet, and sheet-metal job shops spend 35–50 minutes manually opening customer `.DXF`, `.SVG`, and `.STL` files in desktop CAD just to measure true cut length, count interior hole pierces, test stock-sheet nesting, and send a quote—while 70% of quotes never convert and one missed blowback hole or under-counted pierce array can wipe out a job's profit.

**KerfLock** gives any independent fabrication shop an instant, zero-CAD browser storefront deployed on **AWS Amplify**:

- **Zero-CAD Client-Side Computational Geometry (`src/engine/cadParser.ts`):** Parses AutoCAD ASCII `.DXF` (`LWPOLYLINE`, `CIRCLE`, `ARC`, stitched `LINE` loops), `.SVG` fabrication paths, and 3D `.STL` sheet-metal flange meshes in `<15 ms`, extracting exact cut perimeter (`mm`), interior hole pierce count, shoelace net area, and acute `<50°` thermal-deceleration corners.
- **2D Guillotine Stock-Sheet Nesting & Offcut Credit (`src/engine/nestingAndPricing.ts`):** Evaluates `0°` vs `90°` grain rotation plus trailing guillotine remainder strips across `2500 × 1250 mm` stock sheets, crediting clean rectangular offcuts automatically.
- **Automated Fiber-Laser DFM Hazard Scanner:** Flags `CRITICAL` laser pierce blowback risks (`Hole Ø < 1.0× material thickness`), `WARNING` narrow thermal bridges (`< 1.5× thickness`), and acute dross corners before a single sheet is cut.
- **Hard Gross-Margin Floor Guardrail:** Protects shop profitability when high-pierce or low-yield nested jobs would dip below the shop's minimum gross margin floor, generating instant tiered quantity schedules (`1 / 10 / 25 / 50 / 100 pcs`), shareable deep-link URLs (`#quote=...`), and `.JSON` shop-floor production travelers.
- **AWS Amplify Gen 3 Ready (`amplify.jsonc`, `migrations/`, `src/amplifyBackend.ts`):** Ships with `amplify.jsonc` (`spa_fallback: "/index.html"`), PostgreSQL 17 RLS migration (`migrations/20261226151500_create_kerflock_quotes.sql`), and `@aws-amplifygen3/backend-client-js` (`createClient`) ledger sync with seamless zero-login browser fallback.

---

## Local Development & Verification

Requires **Node.js 22.12+**.

```bash
npm install
npm test          # Runs 5/5 Vitest geometry, DFM, nesting & margin-floor unit tests
npm run build     # Type-checks and builds production bundle into dist/
npm run dev       # Starts local Vite dev server
```

## Deploying to AWS Amplify Gen 3

```bash
# Verify credentials (or run `aws login`)
aws amplifygen3 app list

# Create and deploy preview environment from amplify.jsonc
aws amplifygen3 create --name kerflock
aws amplifygen3 deploy
```

## License

MIT — see [`LICENSE`](./LICENSE).
