# Content Workflow

This document outlines the recommended workflow for updating and verifying drug guide content using the provided scripts.

## 1. Source Coverage and Seeding

- Run `pnpm run content:coverage -- --group <group>` to generate a coverage report for a batch or group of drugs. This report identifies required source types and whether sources are search-only, missing, or claim-reviewed.

- For drugs without any sources, create a source pack by running `pnpm run content:seed-batch -- --group <group> --write`. This writes search-only seed records into the cache for each drug in the batch.

## 2. Scaffolding an Appraiser

- Use `pnpm --filter @workspace/scripts run source-review-scaffold-appraiser -- --slug <drug-slug>` to generate a scaffold function for an individual drug. Inspect the generated template and replace all `TODO` placeholders and `example.invalid` URLs with exact public Australian sources (e.g., TGA ARTG, PI/CMI, PBS or guideline documents) and claim-reviewed edits. The script will refuse to write a scaffold if placeholders remain.

- Once sources and edits are specified, write the scaffold file with the `--write` flag, then add the function to the appropriate `source-review-appraisers-<batch>.ts` module and register it in `SOURCE_REVIEW_APPRAISERS`.

## 3. Reviewing and Applying Edits

- Run `pnpm run content:review -- --group <group>` to render proposed edits into HTML for manual review. Use the generated reports to verify that each claim is supported by an exact source and that patient-facing notes are sensible.

- After approval, apply the edits by running `pnpm run content:apply-proposed -- --group <group> --write`. This updates the drug JSON snapshots with the proposed changes.

## 4. Verification

- Always run `pnpm run content:verify:edited` to validate that edited entries meet the contract and placement rules. You can run `pnpm run content:verify:full` to verify all entries, including those that were not edited.

- Run `pnpm run content:coverage` again to ensure no required sources remain missing or search-only.

## 5. Composite Command

For convenience, a composite command can be used to run coverage, apply edits and verify in sequence:

```
pnpm run content:update --group <group>
```

This command runs:

1. Coverage generation
2. Applying proposed edits
3. Verification

---

By following this workflow, contributors can ensure that each drug entry has complete and exact public sources before clinical edits are made and that the final content passes all placement, contract and fact checks.
