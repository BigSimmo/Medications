# Local Port Isolation

This project uses fixed local ports so browser previews, smoke tests, Playwright runs, and final preflight cannot silently connect to a sibling app.

## Assigned Ports

- App slug: `medications`
- Package: `medications`
- Local fixture app: `http://127.0.0.1:8081/`
- Local fixture identity: `http://127.0.0.1:8081/__app-identity.json`
- Live API development port: `8080`
- Database example ports: `5432` and `55432`
- Playwright fixture/proof ports: `19556`, `19558`, `19559`, `19560`, `19561`, `19562`, `19563`

Do not run this project on common framework defaults such as `3000`, `4173`, `5000`, `5001`, `5173`, `5174`, or `8000`.

## Safe Commands

```powershell
npm run audit:workspace
npm run audit:ports
npm run ensure:port
npm run dev:safe
npm run assert:project
npm run final:preflight
```

`npm run dev:safe` starts only the guarded fixture app on `127.0.0.1:8081`. It does not fall back to another port.

`npm run audit:ports` checks the fixed app/API/proof ports, live listeners, sibling project configs, and unsafe hardcoded localhost defaults. It reports sibling projects read-only and does not stop any process.

`npm run assert:project` now verifies both the repository boundary and the running local app identity. Use `npm run assert:boundary` when only the Git/root boundary is needed.

`.local/project-root.lock` is local-only and intentionally ignored. In GitHub Actions, the identity guard still checks the Git root, package name, framework, package manager, and repository identity, but it does not require a local machine lock file.

## If A Port Is Occupied

Run:

```powershell
npm run audit:ports
npm run ensure:port
```

If the occupied port belongs to another app, stop that app from its own terminal. Do not kill broad process names such as `node` or `npm`.

If `8081` is occupied by this project, `ensure:port` verifies `__app-identity.json`, `/api/healthz`, the app shell marker, and the 328-drug fixture before allowing reuse.

## Changing Ports Later

Update `.project-identity.json` first, then update `.project-boundary.json` if the main app port changed. The runtime helper `scripts/local-dev-config.cjs`, Playwright configs, local check runner, and reports read from that identity data.
