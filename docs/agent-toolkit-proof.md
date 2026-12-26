# AWS Agent Toolkit `aws-amplify` Skill Installation & Usage Proof

This repository was engineered using the **`aws-amplify`** core skill from the official **AWS Agent Toolkit** (`https://github.com/aws/agent-toolkit-for-aws`, installed in `.agents/skills/aws-amplify/`).

## 1. Skill Files Installed & Consulted

- `.agents/skills/aws-amplify/SKILL.md`
- `.agents/skills/aws-amplify/references/getting-started.md`
- `.agents/skills/aws-amplify/references/core-app.md`
- `.agents/skills/aws-amplify/references/core-routes.md`
- `.agents/skills/aws-amplify/references/backend-migrations-create.md`
- `.agents/skills/aws-amplify/references/backend-sdk-client.md`
- `.agents/skills/aws-amplify/references/what-not-to-do.md`

## 2. Concrete Architectural Decisions Driven by the `aws-amplify` Skill

1. **`amplify.jsonc` & SPA Routing (`core-app.md`, `core-routes.md`):**
   - Configured `"output_directory": "dist"` for Vite (`getting-started.md` Framework Adapters table) and set top-level `"spa_fallback": "/index.html"` rather than a `"/*"` rewrite rule, preventing `"/*"` from intercepting `/assets/*.js` and `/assets/*.css` bundles at the Amplify CDN edge.
2. **PostgreSQL 17 Migration & `text` User IDs (`backend-migrations-create.md`):**
   - Placed the ordered timestamped SQL schema in `migrations/20261226151500_create_kerflock_quotes.sql` (never in an ignored `schema/` folder).
   - Used `owner_id text not null default auth.uid()` referencing `auth."user"(id)` (`text`, avoiding the `uuid` vs `text` type mismatch documented in Rule 10), paired with explicit `alter table ... enable row level security`, `create policy` rules using `(select auth.uid()) = owner_id`, and explicit `grant` statements for `authenticated`.
3. **Browser Backend Client SDK (`backend-sdk-client.md`):**
   - Integrated `@aws-amplifygen3/backend-client-js` (`createClient(backendUrl, publishableKey)`) in `src/amplifyBackend.ts` with Vite build-time `define` inlining (`vite.config.ts`) rather than calling `createClientFromEnv()` in browser code, with automatic zero-login edge fallback so anyone can test quoting immediately.
4. **Guardrail Compliance (`what-not-to-do.md`):**
   - Kept secrets and environment variables out of `amplify.jsonc`, avoided hand-written IAM/CloudFormation/CDK templates, and excluded `.amplify/`, `amplify.local.json`, and `.secrets/` in `.gitignore`.

## 3. Verified AWS Amplify Gen 3 Production Deployment Receipt

Deployed directly from `amplify.jsonc` using the Amplify Gen 3 CLI (`aws-cli/2.44.4` in AWS CloudShell, region `eu-north-1`):

```text
aws amplifygen3 create --name kerflock
aws amplifygen3 deploy -e production

DeploymentID 7tmiecnqnf created in Environment production!
  ✓ Built in 7.6s
  ✓ Deployed in 1.6s
  ✓ Deployment succeeded! (11s)
  Visit:   https://kerflock.amplify.app
```

Verified `HTTP 200` on `https://kerflock.amplify.app` with Vite SPA asset delivery and client-side DXF/SVG/STL parsing active.
