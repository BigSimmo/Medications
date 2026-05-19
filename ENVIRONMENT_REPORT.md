# Environment Report

Generated for local environment stabilisation. This report documents the current project environment and remaining manual decisions. It does not create cloud resources, deploy, provision databases, or change provider configuration.

## Baseline inspection

| Area                       | Finding                                                                                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Project type               | Node.js workspace for a Clinical Drug Guide API/static SPA and review tooling                                                                                            |
| Framework/app              | Express 5 API serving JSON routes and a static SPA from `artifacts/api-server`                                                                                           |
| Language                   | TypeScript and JavaScript                                                                                                                                                |
| Build tools                | TypeScript project references and esbuild                                                                                                                                |
| Tests                      | Vitest and Playwright                                                                                                                                                    |
| Database layer             | PostgreSQL through Drizzle ORM                                                                                                                                           |
| Package manager            | pnpm 11.1.1 for local workspace development                                                                                                                              |
| Package manager evidence   | `packageManager: pnpm@11.1.1`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.project-identity.json`, README/AGENTS guidance                                                 |
| CI install compatibility   | `package-lock.json` and CI `npm ci` are intentionally present                                                                                                            |
| Node requirement           | Node.js `>=24` from `package.json`; `.nvmrc` now pins local major version `24`                                                                                           |
| Current inspected runtime  | Node.js v24.15.0, npm 11.12.1, pnpm 11.1.1                                                                                                                               |
| Git state before this task | Existing uncommitted changes were present in `.gitignore`, `AGENTS.md`, `README.md`, `package.json`, validation scripts, and untracked `scripts/ensure-project-port.cjs` |
| Git remote                 | `origin https://github.com/BigSimmo/Medications.git`                                                                                                                     |
| Current branch             | `main` tracking `origin/main`                                                                                                                                            |

## Workspace structure

- Root `package.json` orchestrates workspace scripts and local guardrails.
- `artifacts/api-server` contains the Express API, static Clinical Drug Guide SPA, build script, and Playwright/Vitest tests.
- `lib/db` contains Drizzle/PostgreSQL schema and database utilities.
- `lib/api-spec`, `lib/api-client-react`, and `lib/api-zod` contain OpenAPI and generated client/schema packages.
- `scripts` contains local development guards, content review tooling, audit scripts, and fixture validation.
- `.project-identity.json` and `.project-boundary.json` define local project identity, expected ports, and root guardrails.

## Scripts and commands

Key root scripts detected:

- Environment check: `npm run check:env`
- Local dev fixture: `npm run dev`
- Quick validation: `npm run check:quick`
- Release-level validation: `npm run final:preflight`
- Lint/static gate: `npm run lint`
- Unit tests: `npm run test`
- Typecheck: `pnpm run typecheck`
- Build: `pnpm run build`
- Identity checks: `npm run check:identity`, `npm run check:server-owner`, `npm run check:browser-preview`
- Workspace audits: `npm run audit:workspace`, `npm run repo:audit`

Commands intentionally not run by default:

- Deployment or hosting commands
- Database restore/sync/write commands
- Cloud/provider CLI commands
- Dependency upgrade, audit-fix, migration, or codemod commands

## Lockfiles and dependency state

- `pnpm-lock.yaml` exists and is the intended local workspace lockfile.
- `package-lock.json` exists and is intentionally kept for `npm ci` and CI/final-preflight compatibility.
- Multiple lockfiles are intentional, documented, and should not be deleted without an explicit lockfile strategy decision.
- `node_modules` was present during inspection.
- No dependency additions or upgrades were made by this environment stabilisation task.

## Environment variables

Fixture development does not require secrets.

Required for live API/local database runs:

- `DATABASE_URL`
- `PORT`
- `ADMIN_API_KEY`

Used by Docker Compose/self-hosting:

- `DOMAIN`
- `POSTGRES_PASSWORD`
- `ADMIN_API_KEY`
- `ALLOWED_ORIGINS`

Optional local/test variables detected:

- `PLAYWRIGHT_ALLOW_DOWNLOAD_FAILURE`
- `PLAYWRIGHT_FORCE_INSTALL`
- `ALL_DRUG_WORKERS`
- `ALL_DRUG_CHUNK_SIZE`
- `EDITED_DRUG_SLUGS`
- `EDITED_DRUG_CHUNK_SIZE`
- `DRUG_SLUG`
- `DRUG_REPORT_DIR`
- `DRUG_ACCENT`
- `DRUG_SCHEDULE`
- `DRUG_HAS_STATS`
- `LOG_LEVEL`

Optional source-review/check tooling variables detected:

- `AI_INTEGRATIONS_ANTHROPIC_BASE_URL`
- `AI_INTEGRATIONS_ANTHROPIC_API_KEY`
- `API_BASE_URL`

`.env.example` uses placeholders only. Real secrets must remain in `.env` or a secure local secret store and must not be committed or printed.

## Gitignore and generated files

`.gitignore` excludes local dependencies, build outputs, Playwright/test output, generated reports, local env files, logs, caches, local databases, key/certificate files, and local backup formats. `.env.example` remains explicitly unignored.

Generated output that should remain untracked includes:

- `node_modules`
- `dist`
- `coverage`
- `test-results`
- `playwright-report*`
- generated `reports/*` audit/review outputs except curated source evidence that is intentionally tracked
- `.local`
- `tmp`

## Identity and structure concerns

No mixed app identity was found in the inspected project metadata. The project identity is consistently `medications`, with display name `Clinical Drug Guide — WA Health`, expected root `C:\Dev\Apps\Medications`, and fixture dev URL `http://127.0.0.1:8081/`.

The current worktree did contain pre-existing uncommitted changes before this task. Those changes were preserved and should be reviewed separately before committing.

## Validation status

Validation results are recorded in `NEXT_STEPS.md` after the implementation run. Commands should be treated as passed only when listed there as passed.

## Third-party and future-service decisions

| Decision area             | Options                                                              | Recommended option                                                                       | Why                                                         | Cost/billing risk                              | Lock-in risk                                       | Manual action needed                                        |
| ------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------- |
| Backend/data layer        | Continue local fixture snapshot, local Postgres, hosted Postgres     | Use fixture snapshot by default; use local Postgres only when live API testing is needed | Safest local workflow, no external dependency               | None for fixture; possible cost for hosted DB  | Low for local Postgres; medium for hosted provider | Choose hosted provider only when deployment is planned      |
| Database migrations       | Manual Drizzle push, migration workflow, provider-managed migrations | Do not change migration strategy during environment setup                                | Avoids accidental schema changes                            | Possible if run against hosted DB              | Medium                                             | Review migration policy before production use               |
| Authentication            | Current admin API key, external auth provider, no write access       | Keep current local admin API key model                                                   | Existing app already uses it; no new provider required      | None locally                                   | Low                                                | Decide separately before public/hosted use                  |
| Storage                   | Repository/static assets, database storage, cloud object storage     | Keep repository/static assets for local work                                             | No storage provider is required for fixture dev             | None                                           | Low                                                | Reassess only if new file upload/storage features are added |
| Hosting/deployment        | Local only, Docker/self-hosted, hosted platform                      | Local only for now                                                                       | User explicitly requested no deployment                     | Hosted platforms can incur cost                | Medium/high by provider                            | Choose platform manually later                              |
| Analytics                 | None, privacy-preserving analytics, hosted analytics                 | None                                                                                     | Clinical/internal tooling should avoid unnecessary tracking | Hosted analytics may cost money                | Medium                                             | Decide only after privacy review                            |
| Monitoring/error tracking | Local logs, hosted monitoring                                        | Local logs only                                                                          | No external accounts or data sharing needed locally         | Hosted monitoring may cost money               | Medium                                             | Decide before production deployment                         |
| AI/API providers          | No AI calls, optional Anthropic-assisted check tooling               | Treat AI variables as optional tooling only                                              | Avoids required external API credentials                    | API usage can cost money                       | Medium                                             | Manually provide keys only for explicit source-review tasks |
| Search/vector database    | Current in-app search, external search, vector database              | Keep current in-app/static search                                                        | No added infrastructure required                            | External search/vector services can cost money | Medium/high                                        | Reassess only for a product feature request                 |
| Domain/DNS                | localhost, custom domain                                             | Use localhost for local development                                                      | No DNS needed locally                                       | Domain/hosting can cost money                  | Low/medium                                         | Configure manually for deployment only                      |
| PWA/offline behavior      | Existing static app behavior, add PWA/offline                        | Do not change                                                                            | Product redesign is out of scope                            | None                                           | Low                                                | Separate product decision required                          |
