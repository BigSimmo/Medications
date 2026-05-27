# Project Structure

This repository is a pnpm workspace. The root is an orchestration and guardrail
workspace, while the deployable application lives under `artifacts/api-server`.

## Current Structure

```text
.
├── artifacts/api-server/      # Express API, static Clinical Drug Guide app, API tests, Playwright tests
│   ├── src/                   # Backend application source
│   │   ├── routes/            # API route modules
│   │   ├── middlewares/       # Express middleware
│   │   ├── lib/               # API-local utilities such as logger setup
│   │   └── __tests__/         # Vitest API/unit tests
│   ├── static/                # Static browser app assets served by the API
│   └── tests/                 # Playwright browser/proof tests and fixture server
├── lib/                       # Shared workspace packages
│   ├── api-spec/              # OpenAPI source and client generation config
│   ├── api-client-react/      # Generated React Query API client
│   ├── api-zod/               # Generated Zod API schemas/types
│   └── db/                    # Drizzle schema and database package
├── scripts/                   # Maintenance, content-review, audit, guardrail, and local-dev tooling
│   └── src/                   # TypeScript script package source and tests
├── data/                      # Intake examples and data inputs
├── deploy/                    # Docker, Caddy, backup, restore, and self-hosting support
├── docs/                      # Setup, workflow, isolation, and maintenance documentation
├── reports/source-cache/      # Tracked source evidence cache used by the content workflow
└── tmp/                       # Ignored local scratch/output folder
```

## Design Documentation

`docs/current-design-system.md` is the canonical current-state reference for UI and CSS consolidation. Use it with the rendered app as the source of truth. Older extraction notes, mockup references, and historical polish prompts are context only when they conflict with that document.

## Naming Notes

- `artifacts/api-server` is source, not disposable build output. It is named this
  way because the cleaned standalone export kept the deployable API artifact as
  the app package.
- `reports/source-cache` and `reports/source-review-evidence.json` are tracked
  workflow inputs/evidence. Most other generated report files under `reports/`
  are ignored by `.gitignore`.
- Root-level `src`, `app`, `pages`, `components`, `layouts`, `hooks`,
  `services`, `public`, and `assets` folders are intentionally absent. This is
  not a Next.js/Vite frontend app root; the browser app is static and served from
  `artifacts/api-server/static`.

## Boundaries

- Backend runtime code belongs in `artifacts/api-server/src`.
- API-local browser assets belong in `artifacts/api-server/static`.
- Browser and layout validation belongs in `artifacts/api-server/tests`.
- Shared database/schema/client code belongs under `lib`.
- Repository maintenance and content workflow code belongs under `scripts`.
- Local/generated output should stay ignored in `dist`, `test-results`,
  `playwright-report-*`, `tmp`, or the explicitly ignored report files.

## Future Cleanup Recommendation

The clearest long-term structure would rename `artifacts/api-server` to
`apps/api-server`. That move is intentionally not performed here because it
would require coordinated updates across package manifests, workspace config,
Docker, docs, Playwright configs, guard scripts, and CI. The current structure is
safe as long as this document and README make the boundary explicit.
