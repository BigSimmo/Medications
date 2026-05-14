# GitHub Publish Workflow

Use this workflow whenever you want to send local app changes to GitHub.

## Standard Publish

From PowerShell:

```powershell
cd "C:\Users\joshs\OneDrive\Documents\Medication-App-Clean"
.\scripts\publish-to-github.ps1 -Message "Describe what changed"
```

You can also run the same process through pnpm:

```powershell
pnpm run github:push -- -Message "Describe what changed"
```

## Codex Request Shortcut

In this Codex thread, say:

```text
push to git
```

Codex should then run:

```powershell
.\scripts\push-to-git.ps1 -Message "Update clinical drug guide app"
```

This is an explicit publish action. The project is not configured to push after every file save or every commit.

The script will:

1. initialise Git if needed
2. connect the repo to `https://github.com/BigSimmo/medication-app-clean.git`
3. run `pnpm run verify` or, in the local Codex/Windows shell, `node scripts/run-local-checks.mjs verify`
4. stage changed files
5. block database dumps and secret-like files
6. create a commit
7. push to the `main` branch

## Faster Publish When You Already Verified

```powershell
.\scripts\publish-to-github.ps1 -Message "Describe what changed" -SkipVerify
```

Use this only after you have already run:

```powershell
pnpm run verify
```

If global `pnpm` is not available in the local shell, run the equivalent local verification command:

```powershell
node .\scripts\run-local-checks.mjs verify
```

## Optional Auto-Push After Commits

This project can automatically push after a successful local Git commit.

Enable it:

```powershell
cd "C:\Users\joshs\OneDrive\Documents\Medication-App-Clean"
.\scripts\enable-auto-push.ps1
```

Or through pnpm:

```powershell
pnpm run github:auto-push:on
```

Disable it:

```powershell
.\scripts\disable-auto-push.ps1
```

Or:

```powershell
pnpm run github:auto-push:off
```

Important: auto-push does not create commits by itself. It only pushes after a commit has already succeeded. This is safer than auto-committing every file change because it avoids publishing broken intermediate work.

Current default: auto-push after commit is disabled. Use the explicit publish command or ask Codex to "push to git".

## What Not To Put In GitHub

Do not commit:

- `.env` files
- Railway/Postgres URLs
- `ADMIN_API_KEY`
- database dump files such as `.sql`, `.sql.gz`, `.dump`, `.backup`
- local Playwright reports and screenshots

Database imports should be loaded into PostgreSQL separately, not stored in the GitHub source repository.

## If The First Push Is Rejected

If GitHub already has unrelated files on `main`, run:

```powershell
git pull origin main --allow-unrelated-histories
pnpm run github:push -- -Message "Merge local app source"
```

If Git reports merge conflicts, fix the conflicted files first, then run the publish command again.
