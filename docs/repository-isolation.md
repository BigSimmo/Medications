# Repository Isolation

The active Medication App repository is:

```powershell
C:\Dev\Apps\Medication-App-Clean
```

The active GitHub remote is:

```text
https://github.com/BigSimmo/medication-app-clean.git
```

Run this audit after cloning, before publishing, and after any folder move:

```powershell
npm run repo:audit
```

The audit checks the active folder, Git remote, branch tracking, worktrees, submodules, nested repositories, active Git hooks, tracked artifact files, and stale old-repository references.

OneDrive copies are archival only after quarantine. Do not run app servers, Git commands, or publish scripts from archived OneDrive folders.
