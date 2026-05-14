#!/bin/bash
set -e
pnpm install --frozen-lockfile
pnpm --filter db push
pnpm --filter @workspace/scripts run seed-drugs-if-empty
# Drug entry verification — contract + placement + mapping-audit sweep over
# every drug in the DB. Heavy layers (visual, fact-check) are excluded with
# --check-only so this stays fast for a 300+ drug DB. The sweep is run in
# ADVISORY mode (we capture exit code but never fail post-merge): findings
# are author-data quality issues, not deployment blockers. Run
# `pnpm --filter @workspace/scripts run check-drug-entry -- <slug>` for
# strict per-entry verification (exit 1 on RED).
pnpm --filter @workspace/scripts run check-drug-entry -- --all --check-only || \
  echo "⚠️  Drug entry sweep returned RED findings (advisory; post-merge continues)."
