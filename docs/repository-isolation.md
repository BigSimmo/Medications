# Repository Isolation

The active Medications repository is:

```powershell
C:\Dev\Apps\Medications
```

The expected future GitHub remote is:

```text
https://github.com/BigSimmo/Medications.git
```

Run this audit after cloning, before the first push, and after any folder move:

```powershell
npm run repo:audit
```

The audit checks the active folder, optional Git remote, branch tracking once a remote exists, worktrees, submodules, nested repositories, active Git hooks, tracked artifact files, and stale old-repository references. A missing remote is valid before the first GitHub connection; a wrong remote is not.

Do not run app servers, tests, Git commands, or Codex work from copied, cloud-synced, archive, or sibling folders. The active root above is the only supported local project path.
