# GitHub Publish Workflow

Use this workflow whenever you want to send local app changes to GitHub.

The only active working copy is:

```powershell
C:\Dev\Apps\Medication-App-Clean
```

The GitHub remote must be:

```text
https://github.com/BigSimmo/medication-app-clean.git
```

## Standard Publish

From PowerShell:

```powershell
cd "C:\Dev\Apps\Medication-App-Clean"
.\scripts\publish-to-github.ps1 -Message "Describe what changed"
```

The publish script is intentionally guarded. It refuses to:

- initialise a new Git repository
- change the configured remote
- publish from outside `C:\Dev\Apps\Medication-App-Clean`
- publish from any branch other than `main`
- publish if `main` is not tracking `origin/main`
- commit secret-like files, database dumps, build output, or test output

## Faster Publish When Already Verified

```powershell
.\scripts\publish-to-github.ps1 -Message "Describe what changed" -SkipVerify
```

Use `-SkipVerify` only after the current checkout has already passed:

```powershell
npm run repo:audit
npm run check
```

## Manual Only

This repository does not use auto-push hooks. Publishing requires an explicit run of `scripts/publish-to-github.ps1`.

If a `.git/hooks/post-commit`, `.git/hooks/post-merge`, or `.git/hooks/pre-push` file appears, `npm run repo:audit` will fail until the hook is removed.

## What Not To Put In GitHub

Do not commit:

- `.env` files
- Railway/Postgres URLs
- `ADMIN_API_KEY`
- database dump files such as `.sql.gz`, `.dump`, `.backup`
- local Playwright reports and screenshots
- `node_modules`, `.tools`, `dist`, coverage, or TypeScript build cache files

Database imports should be loaded into PostgreSQL separately, not stored in the GitHub source repository.

## First Push Or Rejected Pushes

This repository has already been created and connected. Do not use unrelated-history merges for this project.

If a push is rejected, stop and inspect `git status`, `git fetch origin main`, and `git log --oneline --decorate --graph --max-count=12 --all` before attempting a pull or rebase.
