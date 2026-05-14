# Fast Core Checks

Use this lane while editing the app. It is designed to catch common high-impact failures quickly without requiring a database, Railway, or the full all-drug visual sweep.

## Command

```powershell
node .\scripts\run-local-checks.mjs fast
```

Equivalent package scripts:

```powershell
pnpm run check:fast
pnpm run verify:fast
```

`core` is an alias for the same local runner mode:

```powershell
node .\scripts\run-local-checks.mjs core
```

## What It Runs

- `project audit`: deployment, scripts, restore flow, OpenAPI coverage, secret-doc, and unsafe drift checks.
- `design audit`: static responsive/accessibility guardrails, dangerous layout patterns, fixture wiring, and design-bug test coverage.
- `typecheck`: root, scripts, API, and database TypeScript checks.
- `unit`: scripts and API unit tests.
- `fixture smoke`: database-free Playwright smoke coverage for app loading and core UI behaviour.
- `diagnostic smoke screen`: structured browser diagnostics for design-looking bugs with likely-cause labels.
- `design-bugs`: fast responsive geometry checks at 320, 375, 390, 430, 768, and 1280 px.

## What It Catches

- Broken imports, types, package boundaries, or workspace references.
- Missing or stale critical scripts.
- Unsafe secret examples or project configuration drift.
- Reintroduced hardcoded local API assumptions.
- Common UI structural bugs that look like design problems:
  - body or main horizontal overflow
  - patient alert attached to neighbouring content
  - hidden panels reserving space
  - overlays extending outside the viewport
  - sticky navigation covering the first content surface
  - hero titles colliding with schedule, class, compare, or favourite controls
  - duplicate IDs and broken state transitions that make visual bugs hard to trace
- Regressions in command palette, patient panel, compare modal, and core drug navigation.

## What It Intentionally Skips

- Full design E2E sweep: run `node .\scripts\run-local-checks.mjs design`.
- Full all-drug layout sweep: run `node .\scripts\run-local-checks.mjs all-drugs`.
- Production build: run `node .\scripts\run-local-checks.mjs build`.
- Live database/API E2E: run `node .\scripts\run-local-checks.mjs live` with `DATABASE_URL` set.
- Railway or production database changes.

Run only the diagnostic smoke screen with:

```powershell
node .\scripts\run-local-checks.mjs diagnostic
```

Use `fast` before committing routine changes. Use full `verify` before publishing a larger batch of changes.
