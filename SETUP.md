# Setup Guide

This document provides concise steps to get your local Medications development environment up and running.

## Requirements

- **Node.js 24 or newer** – the project is developed and tested against Node 24.
- **pnpm 11.1.1** – declared in `package.json` and used by Docker builds. You can install it globally with `npm install -g pnpm` if needed.
- **Git** for version control.

## Installation

1. **Clone the repository** and ensure you are working from the clean `medications` root.
2. **Install dependencies** using `npm ci` for a clean, deterministic install, then run `pnpm install` for the workspace:

   ```powershell
   npm ci
   pnpm install
   ```

3. **Configure environment variables** by copying `.env.example` to `.env` and replacing the placeholder values only on your machine. *Never commit `.env` files or real secrets to the repository.*

4. **Verify your local environment** before starting new work:

   ```powershell
   npm run check:env
   ```

## Running the app locally

To review the Clinical Drug Guide in a browser, use the guarded fixture server:

```powershell
npm run dev
```

This binds to `127.0.0.1:8081`. Use `npm run app:link` or `npm run app:run` to confirm the app identity before trusting a browser tab. See the README for additional app links and parameters.

## Running the API server

The live API server requires a PostgreSQL database and an admin API key. Set these variables in your shell and start the server:

```powershell
$env:DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/clinical_drug_guide"
$env:ADMIN_API_KEY = "replace-with-a-local-secret"
pnpm --filter @workspace/api-server run dev
```

Once running, the API is available at `http://localhost:8080/api/`.

## Troubleshooting

- If `npm run dev` reports that the port is occupied, use:
  ```powershell
  npm run dev:safe:stop-wrong
  ```
  to terminate only clearly local dev servers.
- If Playwright browser dependencies cannot be installed in a restricted environment, set `PLAYWRIGHT_ALLOW_DOWNLOAD_FAILURE=1` for that run. Browser coverage will be skipped.
- If identity or boundary checks fail, verify you are in the correct project root and that `.project-boundary.json` and `.project-identity.json` match your environment.

Refer back to the main README for detailed commands on testing, auditing, and content workflows.
