# Medications App Fix Implementation Plan

Date: 2026-06-11

Scope: staged build and implementation approach for the previously identified Clinical Drug Guide fixes. This document is intentionally a plan-first change. It does not change application behaviour, clinical content, routes, CSS, or API contracts.

## 1. Strategy summary

- Fix clinical correctness before visual polish. Patient-context renal logic can influence which rows are highlighted, so eGFR/CrCl separation is the first engineering priority.
- Fix accessibility defects alongside correctness, not after it. The patient panel is a core clinical workflow, so sex-toggle state and validation errors must be exposed clearly to keyboard and assistive-technology users.
- Keep changes small and reviewable. The app has a large static SPA file and a large global CSS cascade, so broad rewrites would add avoidable regression risk.
- Add tests before or with behaviour changes. The first batch should include renal matching tests and accessibility assertions so future refactors do not reintroduce unsafe behaviour.
- Delay broad CSS redesign. `drug-guide.css` contains multiple legacy token families and documented cascade-sensitive areas. CSS deletion should only happen after computed-style or visual baselines.
- Prefer precise UX recovery states over new UI systems. Reuse existing app-state patterns for invalid compare links and boot errors.
- Treat CSP tightening as a staged security project. Inline styles must be inventoried and reduced before removing `style-src 'unsafe-inline'`.
- Measure performance before optimising contracts or indexes. The initial drug index can grow, but endpoint changes and database indexes should be justified by data.
- Refactor `drug-guide.js` only after tests exist. Extract patient-context helpers first, then search and compare helpers later.
- Preserve the existing product intent: calm, clinically usable, premium, readable, mobile-aware, and conservative.

## 2. Recommended fix order

| Order | Priority | Area | Fix | Why now | Files | Risk | Verification |
|---:|---|---|---|---|---|---|---|
| 1 | P1 | Clinical correctness | Separate eGFR, CrCl and SCr in patient-context matching | Prevents misleading renal row highlighting | `artifacts/api-server/static/drug-guide.js` | Medium | Unit test renal rules; manual patient panel review |
| 2 | P1 | Clinical correctness | Replace CrCl hint eGFR-stage copy | Same logic area, low effort, high clarity | `drug-guide.js` | Low | Playwright/manual assertion for `#ppScrHint` |
| 3 | P1 | Testing | Add renal regression tests | Locks correctness before refactors | `artifacts/api-server/tests/*` | Low | `pnpm --filter @workspace/api-server run test:unit` |
| 4 | P1 | Accessibility | Add `aria-pressed` to patient sex toggle | Confirmed accessible-state gap | `clinical-drug-guide.html`, `drug-guide.js` | Low | Playwright + manual keyboard/screen-reader check |
| 5 | P1 | Accessibility | Associate patient validation errors with fields | Core form accessibility | `clinical-drug-guide.html`, `drug-guide.js` | Medium | Axe + field-level DOM assertions |
| 6 | P2 | UX copy | Replace local-dev boot error copy | Safe production polish | `drug-guide.js` | Low | Fetch-failure test/manual intercept |
| 7 | P2 | UX recovery | Add invalid compare-hash recovery state | Fixes shared-link dead end | `drug-guide.js` | Low | Navigate to invalid `#compare=` hash |
| 8 | P2 | UX accuracy | Count unique medicines in palette footer | Removes confusing count inflation | `drug-guide.js` | Medium | Search tests with overlapping result groups |
| 9 | P2 | Accessibility | Update favourite button accessible labels | Small screen-reader improvement | `drug-guide.js` | Low | DOM assertion before/after toggle |
| 10 | P2 | Design system | Create design token map | Safe prerequisite for CSS consolidation | `docs/design-token-map.md`, `drug-guide.css` | Low | Documentation review |
| 11 | P2 | Architecture | Extract converter quickref CSS | Improves maintainability/cacheability | `converter-quickref.ts`, new CSS file | Medium | Quickref visual/print/a11y review |
| 12 | P2 | Build reliability | Add static asset cache-key guard | Prevents stale immutable assets | `scripts/check-static-cache-keys.mjs`, `package.json` | Medium | Negative test with changed CSS and unchanged HTML |
| 13 | P2 | Security | Inventory and reduce inline style dependencies | Required before CSP tightening | `app.ts`, `drug-guide.js`, `drug-guide.css` | Medium | Existing CSP audit + visual checks |
| 14 | P2 | Privacy/ops | Add safe admin mutation logs | Improves audit trail without leaking secrets | `routes/drugs.ts` | Low | Route tests/log inspection |
| 15 | P3 | Performance | Measure initial index payload | Avoid premature API/index changes | `services/drugs.ts`, scripts/tests | Low | Payload and boot timing report |
| 16 | P3 | Maintainability | Add patient metadata validation audit | Prevents silent metadata loss | `services/drugs.ts`, `scripts/src/*` | Medium | Audit fails on invalid fixture metadata |
| 17 | P3 | Maintainability | Clarify misleading `lint` script | Reduces CI confusion | `package.json`, README/SETUP if needed | Low | `npm run lint` semantics documented |
| 18 | P3 | Motion | Centralise reduced-motion scroll behaviour | Polished accessible interaction | `drug-guide.js` | Low | Reduced-motion browser emulation |
| 19 | P3 | Responsive QA | Add focused 320 px / 200% zoom checks | Guards mobile regressions | Playwright layout specs | Medium | Layout-bugs-fast suite |
| 20 | P3 | Data display | Rename compare diff copy to record-difference language | Avoids overstating exact string diff algorithm | `drug-guide.js` | Low | Compare view copy check |

## 3. Stage 1: Safety and clinical correctness

### 3.1 Separate eGFR, CrCl and SCr in renal patient context

**Problem**

Patient context currently risks treating calculated Cockcroft-Gault CrCl as a generic renal metric that can satisfy either eGFR or CrCl metadata rules.

**Why it matters**

Medication renal thresholds may be eGFR-based, CrCl-based, or SCr-based. These are not clinically interchangeable. A clinical review aid must label and match the metric actually used.

**Exact implementation approach**

File: `artifacts/api-server/static/drug-guide.js`

Update `normalizePatientContext(ctx)` so it returns separate values:

- `manualEgfr`: parsed from manual eGFR override only.
- `crcl`: calculated only when SCr, weight, age and sex are all present.
- `scr`: parsed serum creatinine value.

Remove any generic `renalMetric` behaviour from matching logic. In `patientFactorMatches(factor, match, ctxInfo)`, renal matching should follow this order:

```js
case 'renal': {
  if (match?.scr) return thresholdMatches(ctxInfo.scr, match.scr);
  if (match?.egfr) return ctxInfo.manualEgfr != null && thresholdMatches(ctxInfo.manualEgfr, match.egfr);
  if (match?.crcl) return ctxInfo.crcl != null && thresholdMatches(ctxInfo.crcl, match.crcl);
  return ctxInfo.manualEgfr != null || ctxInfo.crcl != null || ctxInfo.scr != null;
}
```

Adapt this to the actual surrounding code rather than pasting blindly.

Update all display paths:

- `patientFactorDisplay`
- `getPatientContextChips`
- `renderActiveChips`
- `renderPatientDraftPreview`
- `updatePatientBadge`
- `updateScrHint`
- any copied note or summary text that refers to renal metrics

Use these labels consistently:

| Source | Display |
|---|---|
| Manual eGFR override | `eGFR X mL/min/1.73m²` |
| Cockcroft-Gault estimate | `CrCl ≈ X mL/min` |
| Serum creatinine only | `SCr X µmol/L` |

**Files to change**

- `artifacts/api-server/static/drug-guide.js`
- `artifacts/api-server/tests/*` for regression coverage

**Tests to add**

Add unit-level coverage for the pure patient-context helpers where possible:

1. SCr + age + weight + sex calculates CrCl.
2. Calculated CrCl does not match `match.egfr`.
3. Manual eGFR matches `match.egfr`.
4. Calculated CrCl matches `match.crcl`.
5. SCr matches `match.scr`.
6. The display label says CrCl for calculated values.

If pure helper import is difficult, use a focused Playwright test that opens the patient panel and verifies UI behaviour against fixture data.

**Manual verification**

1. Open `/#acamprosate`.
2. Open Patient.
3. Enter sex, age, weight and serum creatinine only.
4. Confirm UI shows `CrCl`, not `eGFR`.
5. Confirm eGFR-only metadata rows do not match.
6. Add manual eGFR.
7. Confirm eGFR-only metadata rows match only after eGFR is entered.
8. Confirm CrCl-specific rows still match calculated CrCl.

**Regression risk**

Medium. The affected logic controls patient-context highlighting and summary copy.

**Acceptance criteria**

- eGFR, CrCl and SCr are distinct in state, matching and copy.
- Calculated CrCl is never labelled as eGFR.
- Existing non-renal patient-context factors still work.
- Tests cover the eGFR/CrCl separation.

### 3.2 Replace CrCl hint eGFR-stage copy

**Problem**

The SCr hint can display CrCl while appending eGFR-style staging language.

**Why it matters**

Cockcroft-Gault CrCl is not an eGFR/CKD stage. The hint should remain clinically precise.

**Exact implementation approach**

File: `artifacts/api-server/static/drug-guide.js`

Change SCr hint copy to:

```text
CrCl ≈ X mL/min by Cockcroft-Gault
```

If manual eGFR is also set, use copy that makes both inputs explicit, for example:

```text
CrCl ≈ X mL/min by Cockcroft-Gault. Manual eGFR override is also set.
```

Do not append CKD G-stage labels to CrCl.

**Tests to add**

- UI or unit assertion that `#ppScrHint` contains `CrCl` and `Cockcroft-Gault` after complete CrCl inputs.
- Assertion that the hint does not contain eGFR-stage text.

**Manual verification**

Enter complete SCr inputs and inspect the hint text.

**Regression risk**

Low.

**Acceptance criteria**

- CrCl hint is neutral and clinically precise.
- Manual eGFR remains visibly separate.

### 3.3 Renal regression tests

**Problem**

Without tests, later refactors could reintroduce eGFR/CrCl conflation.

**Exact implementation approach**

Prefer unit tests for exported/available helper functions. If helper access is limited by classic browser script structure, use either:

- existing `globalThis.drugGuideUtils` export paths, or
- a focused Playwright test around the patient panel.

Suggested test names:

- `patient context distinguishes manual eGFR from calculated CrCl`
- `calculated CrCl satisfies CrCl metadata but not eGFR metadata`
- `serum creatinine matching remains separate from renal threshold matching`

**Files likely involved**

- `artifacts/api-server/static/drug-guide.js`
- `artifacts/api-server/tests/*.spec.ts` or unit test file

**Verification commands**

```bash
node --check artifacts/api-server/static/drug-guide.js
pnpm --filter @workspace/api-server run test:unit
```

If browser assertions are added:

```bash
pnpm --filter @workspace/api-server run test:accessibility
pnpm --filter @workspace/api-server run test:smoke-critical
```

## 4. Stage 2: Accessibility

### 4.1 Patient sex toggle `aria-pressed`

**Problem**

The patient sex buttons use visual active state without exposed pressed state.

**Why it matters**

Keyboard and screen-reader users need the selected state announced.

**Implementation approach**

Files:

- `artifacts/api-server/clinical-drug-guide.html`
- `artifacts/api-server/static/drug-guide.js`

HTML initial state:

```html
<button type="button" class="pp-sex-btn" data-value="m" id="ppSexM" aria-pressed="false">M</button>
<button type="button" class="pp-sex-btn" data-value="f" id="ppSexF" aria-pressed="false">F</button>
<button type="button" class="pp-sex-btn" data-value="" id="ppSexNone" aria-pressed="true">Not specified</button>
```

JS helper:

```js
const syncSexButtons = (value) => {
  sexBtns.forEach((btn) => {
    const isActive = btn.dataset.value === value;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  });
};
```

Use this helper in:

- field sync
- click handler
- clear/reset handler

**Tests**

- Click each sex button and assert the selected one has `aria-pressed="true"`.
- Axe checks should remain clean.

**Manual verification**

Keyboard-only patient-panel flow.

**Regression risk**

Low.

### 4.2 Patient validation field association

**Problem**

Validation errors are summary-level and not clearly tied to specific fields.

**Why it matters**

Users need to know which field failed and why. Assistive technology requires `aria-invalid` and associated descriptions.

**Implementation approach**

Files:

- `artifacts/api-server/static/drug-guide.js`
- optionally `artifacts/api-server/clinical-drug-guide.html`

Change validation to return structured errors:

```js
{ field: 'age', message: 'Age must be 1–110 years.' }
```

Create a field map for:

- `age` -> `#ppAge`
- `weight` -> `#ppWeight`
- `scr` -> `#ppScr`
- `egfr` -> `#ppEgfr`
- `qtc` -> `#ppQtc`

For each invalid field:

- set `aria-invalid="true"`
- render a field-level `.pp-field-error`
- connect the field to the error with `aria-describedby`

When valid:

- set `aria-invalid="false"`
- hide or clear the field-level error
- preserve existing hint descriptions

**Tests**

- Invalid age sets `#ppAge[aria-invalid="true"]` and visible field error.
- Invalid SCr sets `#ppScr[aria-invalid="true"]` and visible field error.
- Apply button disabled while invalid.
- Axe accessibility suite remains clean.

**Manual verification**

Enter invalid values, tab through fields, and confirm errors remain discoverable.

**Regression risk**

Medium because field/hint DOM relationships change.

### 4.3 Favourite button accessible label

**Problem**

Hero favourite button uses a generic accessible label.

**Implementation approach**

File: `artifacts/api-server/static/drug-guide.js`

In render and sync logic, set:

- `aria-label="Add to favourites"` when not favourited
- `aria-label="Remove from favourites"` when favourited

Keep `aria-pressed`.

**Tests**

- Assert label before and after toggling.

**Regression risk**

Low.

### 4.4 Reduced motion consistency

**Problem**

Some scroll paths use smooth scrolling without checking reduced-motion preference.

**Implementation approach**

File: `artifacts/api-server/static/drug-guide.js`

Add central helpers:

```js
const prefersReducedMotion = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const scrollBehavior = () => prefersReducedMotion() ? 'auto' : 'smooth';
```

Use for:

- scroll-to-top
- section jumps
- guide target scrolling
- any other smooth-scroll calls

**Tests/manual checks**

- Emulate reduced motion and confirm scroll behaviour is immediate.

**Regression risk**

Low.

## 5. Stage 3: UX and recovery states

### 5.1 Production-safe boot error copy

**Problem**

Boot error copy refers to the local API.

**Implementation approach**

File: `artifacts/api-server/static/drug-guide.js`

Replace with:

```text
Refresh the page. If this persists, the medication service may be unavailable.
```

Keep the existing Refresh action.

**Verification**

Simulate `/api/drugs/categories` failure and inspect the error state.

### 5.2 Invalid compare hash recovery

**Problem**

Invalid `#compare=` hashes silently fall through.

**Implementation approach**

File: `artifacts/api-server/static/drug-guide.js`

In hash routing, when a compare hash is present but fewer than two valid medicines resolve, render app-state copy:

- Title: `Comparison link unavailable`
- Message: `One or more medicines in this comparison could not be found.`
- Action: `Search medicines`

The action should call `openPalette()`.

**Verification**

Navigate to:

```text
/#compare=missing-one,missing-two
```

Expected:

- recovery state displays
- search action opens palette
- no console error

### 5.3 Unique search count

**Problem**

Palette footer can count grouped result rows rather than unique medicines.

**Implementation approach**

File: `artifacts/api-server/static/drug-guide.js`

Track visible unique drug IDs in a `Set`. Add IDs from:

- visible name/category results
- indication results
- mechanism results

If the label says `medications`, count unique medicines. If the implementation intentionally counts grouped rows, relabel as `results` instead.

**Verification**

Search terms that match both mechanism and medicine names should not inflate a `medications` count.

### 5.4 Compare copy precision

**Problem**

Compare mode uses exact row fingerprints, not true clinical equivalence logic.

**Implementation approach**

File: `artifacts/api-server/static/drug-guide.js`

Keep the algorithm. Adjust copy:

- `Record differs`
- `No record differences detected`

Avoid broad phrases such as `No major differences` unless clinically validated.

**Verification**

Open compare view and inspect labels in all compare modes.

## 6. Stage 4: Design-system foundation

### 6.1 Token map and CSS alias consolidation strategy

**Problem**

The CSS has multiple token families and a high-risk cascade.

**Implementation approach**

Files:

- `docs/design-token-map.md`
- `docs/current-design-system.md`
- `artifacts/api-server/static/drug-guide.css`

Create a token map with columns:

| Current token | Canonical token | Category | Used by | Replacement status | Notes |
|---|---|---|---|---|---|

Start with documentation only. Then consolidate one component area per PR:

1. buttons and focus states
2. app-state surfaces
3. copy controls
4. badges/chips
5. modal/dialog shells
6. related cards
7. compare controls

Rule: baseline first, consolidate second, delete last.

**Acceptance criteria**

- Token map exists.
- No CSS aliases are deleted without baseline evidence.
- Visual output remains stable.

### 6.2 External converter quickref CSS

**Problem**

`converter-quickref.ts` embeds a large CSS block inside a TypeScript template string.

**Implementation approach**

Files:

- `artifacts/api-server/src/routes/converter-quickref.ts`
- new `artifacts/api-server/static/converter-quickref.css`

Steps:

1. Move the embedded `<style>` content to the new CSS file.
2. Link it from generated HTML:

```html
<link rel="stylesheet" href="/api/static/converter-quickref.css?v=20260611">
```

3. Preserve print styles.
4. Preserve quickref route HTML body and markdown rendering.
5. Add the CSS file to formatting/audit coverage if relevant.

**Verification**

- `/api/converter-quickref` desktop review
- mobile review at 390 px
- print preview
- accessibility test

### 6.3 Static asset cache-key guard

**Problem**

Static assets are immutable, but cache keys are manually edited in HTML.

**Implementation approach**

Files:

- new `scripts/check-static-cache-keys.mjs`
- `package.json`
- optionally `scripts/run-local-checks.mjs`

Guard logic:

- Detect changed static assets:
  - `artifacts/api-server/static/drug-guide.css`
  - `artifacts/api-server/static/drug-guide.js`
  - `artifacts/api-server/static/drug-guide-core.js`
  - `artifacts/api-server/static/drug-guide-provenance.js`
- If any changed, require the corresponding `?v=` key in `artifacts/api-server/clinical-drug-guide.html` to change.
- Fail with a clear message.

Suggested package script:

```json
"check:static-cache-keys": "node ./scripts/check-static-cache-keys.mjs"
```

Add to a safe check path after the script is proven stable.

**Verification**

- Change CSS only: check fails.
- Change CSS and HTML cache key: check passes.

### 6.4 Disabled/focus state consistency

**Implementation approach**

Consolidate global disabled and focus-visible patterns without redesigning surfaces.

Check:

- buttons
- icon buttons
- palette chips
- sex buttons
- compare controls
- copy actions

Add only minimal CSS necessary to make disabled state visible and focus state consistent.

## 7. Stage 5: Security, privacy and operational safety

### 7.1 CSP inline-style reduction plan

**Problem**

CSP still needs inline styles for dynamic app accents and layout.

**Implementation approach**

Files:

- `artifacts/api-server/src/app.ts`
- `artifacts/api-server/static/drug-guide.js`
- `artifacts/api-server/static/drug-guide.css`

Steps:

1. Run or extend existing CSP audit.
2. Classify inline styles:
   - accent colours
   - dynamic layout values
   - temporary visibility/state
   - static/decorative styles that can become classes
3. Replace low-risk styles first.
4. Decide whether accents become finite classes or remain sanitised CSS variables.
5. Tighten CSP only when inline style inventory proves it is safe.

**Guardrails**

- Do not remove `style-src 'unsafe-inline'` prematurely.
- Do not break drug accent rendering.
- Do not weaken existing helmet security headers.

### 7.2 Quickref markdown trust note

**Implementation approach**

File: `artifacts/api-server/src/routes/converter-quickref.ts`

Add a comment near markdown rendering:

```ts
// The quick reference markdown is repo-controlled trusted content. Do not render
// user-provided or external markdown here unless the resulting HTML is sanitised.
```

No sanitiser dependency is needed unless the content source changes.

### 7.3 Admin mutation audit logging

**Implementation approach**

File: `artifacts/api-server/src/routes/drugs.ts`

Add structured success logs for create/update/delete:

- `action`
- `drugId`
- `slug` or `name` only where already returned
- request ID if already available from logger/request context

Do not log:

- bearer token
- `ADMIN_API_KEY`
- authorisation header
- full payload
- secrets
- future patient-identifying data

**Verification**

- Mutation tests still pass.
- Logs contain useful non-sensitive identifiers only.

## 8. Stage 6: Performance and scalability

### 8.1 Measure initial payload first

**Problem**

Initial boot fetches all category/index metadata and may grow.

**Implementation approach**

Measure before changing contracts. Add a script, test helper, or local report that records:

- `/api/drugs/categories` response size
- JSON parse time
- app boot render time if feasible
- drug count
- indication row count
- source-review row count

**Decision threshold**

Only introduce a lean endpoint if measurement shows meaningful boot cost.

### 8.2 Lean index endpoint if justified

Potential endpoint:

```text
GET /api/drugs/index
```

It should return only fields needed for search/palette/initial display. Full drug detail should remain lazy-loaded through `/api/drugs/:id`.

Do not break `/api/drugs/categories` until replacement behaviour is verified.

### 8.3 DB index strategy if justified

File: `lib/db/src/schema/drugs.ts`

Potential future indexes:

- `drug_sections_drug_sort_idx` on `drugId`, `sectionSort`, `rowSort`
- `drug_sections_drug_type_idx` on `drugId`, `sectionType`

Add only with query evidence or clear production-scale requirement.

## 9. Stage 7: Maintainability and refactoring

### 9.1 Test before extraction

Before splitting `drug-guide.js`, add tests for:

- patient-context normalisation
- renal matching
- validation
- risk classification
- search count/ID uniqueness
- compare copy or diff mode behaviour

### 9.2 Patient-context helper extraction

Potential file:

```text
artifacts/api-server/static/drug-guide-patient-context.js
```

Expose through `globalThis.drugGuidePatientContext` if preserving classic script loading.

Extract only after tests pass:

- `calcCrCl`
- `pcNumber`
- `normalizePatientContext`
- `thresholdMatches`
- `patientFactorMatches`
- `validatePatientDraft`
- `getPatientAlerts` if dependency shape remains manageable

Do not change behaviour during extraction.

### 9.3 Search helper extraction

Potential file:

```text
artifacts/api-server/static/drug-guide-search.js
```

Move only pure indexing/scoring/count helpers after tests exist.

### 9.4 Compare helper extraction

Potential file:

```text
artifacts/api-server/static/drug-guide-compare.js
```

Move exact diff/fingerprint/copy helpers after compare tests exist.

### 9.5 Invalid patient metadata audit

Problem: invalid patient metadata can be silently dropped at runtime.

Implementation approach:

- Add content-audit script that validates row patient metadata against `patientMetadataSchema`.
- Fail CI/local content checks on invalid metadata.
- Optional runtime warning in development/audit mode only.

### 9.6 Lint script clarification

Problem: `npm run lint` is not a traditional JS/CSS lint.

Implementation approach:

- Do not add dependencies in the first batch.
- Document current meaning or rename later to `check:static`.
- Add true linting only with explicit rule set and dependency justification.

## 10. First implementation batch

### Goal

Fix the highest-risk patient-context correctness issue and the simplest confirmed accessibility defect, with regression tests.

### Files to change

- `artifacts/api-server/static/drug-guide.js`
- `artifacts/api-server/clinical-drug-guide.html`
- `artifacts/api-server/tests/*`

### Ordered tasks

1. Update `normalizePatientContext` to return separate `manualEgfr`, `crcl`, and `scr` values.
2. Update `patientFactorMatches` so `match.egfr`, `match.crcl`, and `match.scr` are evaluated against their matching metric only.
3. Update renal display copy in patient chips, badge text, draft preview, summary and copied note output.
4. Replace CrCl hint copy with `CrCl ≈ X mL/min by Cockcroft-Gault`.
5. Add initial `aria-pressed` attributes to sex buttons in HTML.
6. Add a `syncSexButtons` helper and call it whenever sex state changes.
7. Replace boot error copy if the edit is adjacent and low risk.
8. Add renal regression tests.
9. Add sex-toggle accessibility test.

### Code areas/functions

- `calcCrCl`
- `normalizePatientContext`
- `patientFactorMatches`
- `patientFactorDisplay`
- `getPatientContextChips`
- `renderActiveChips`
- `renderPatientDraftPreview`
- `updatePatientBadge`
- `updateScrHint`
- patient panel sex-button event handlers
- app boot fetch error state

### Expected behaviour changes

- Calculated Cockcroft-Gault value is labelled CrCl.
- Manual eGFR remains a separate override.
- eGFR metadata rules do not match calculated CrCl.
- CrCl metadata rules match calculated CrCl.
- Sex toggle selected state is exposed with `aria-pressed`.
- Boot error copy is production-safe.

### Tests

Minimum tests:

- renal unit/browser regression for eGFR-only rule
- renal unit/browser regression for CrCl-only rule
- CrCl hint copy assertion
- sex toggle `aria-pressed` assertion

### Commands to run

```bash
node --check artifacts/api-server/static/drug-guide.js
pnpm --filter @workspace/api-server run test:unit
pnpm --filter @workspace/api-server run test:accessibility
pnpm --filter @workspace/api-server run test:smoke-critical
```

If tests cannot be run in the working environment, record that explicitly and provide manual verification notes.

### Manual QA

- Open `/#acamprosate`.
- Open Patient.
- Enter sex, age, weight and serum creatinine only.
- Confirm CrCl display and hint copy.
- Confirm eGFR-only rows do not match without manual eGFR.
- Enter manual eGFR.
- Confirm eGFR-only rows can match.
- Confirm CrCl-only rows match calculated CrCl.
- Use keyboard to select sex options.
- Confirm selected sex has `aria-pressed="true"`.
- Confirm no console errors.

## 11. Suggested commit/PR breakdown

### PR 1: Renal correctness and tests

**Scope**

Separate eGFR, CrCl and SCr in patient-context logic.

**Files**

- `artifacts/api-server/static/drug-guide.js`
- `artifacts/api-server/tests/*`

**Checks**

```bash
node --check artifacts/api-server/static/drug-guide.js
pnpm --filter @workspace/api-server run test:unit
pnpm --filter @workspace/api-server run test:smoke-critical
```

**Rollback risk**

Medium. Behavioural logic changes affect patient-context highlighting.

**Acceptance criteria**

Renal tests pass and manual patient-panel renal flows are correct.

### PR 2: Patient-panel accessibility

**Scope**

Add sex-toggle `aria-pressed`, field-associated validation errors and favourite button label improvements.

**Files**

- `artifacts/api-server/clinical-drug-guide.html`
- `artifacts/api-server/static/drug-guide.js`
- accessibility tests

**Checks**

```bash
pnpm --filter @workspace/api-server run test:accessibility
pnpm --filter @workspace/api-server run test:layout-bugs-fast
```

**Rollback risk**

Low to medium.

**Acceptance criteria**

Axe remains clean and keyboard form flow is improved.

### PR 3: UX recovery states

**Scope**

Production-safe boot error copy, invalid compare hash recovery, unique search count and compare copy precision.

**Files**

- `artifacts/api-server/static/drug-guide.js`
- tests as needed

**Checks**

```bash
pnpm --filter @workspace/api-server run test:smoke-critical
pnpm --filter @workspace/api-server run test:accessibility
```

**Rollback risk**

Low.

**Acceptance criteria**

Invalid compare links and fetch failures provide clear recovery.

### PR 4: Static asset cache-key guard

**Scope**

Add guard script and wire it into an appropriate check path.

**Files**

- `scripts/check-static-cache-keys.mjs`
- `package.json`
- optionally `scripts/run-local-checks.mjs`

**Checks**

```bash
node scripts/check-static-cache-keys.mjs
npm run check:quick
```

**Rollback risk**

Medium because a false positive can block local/CI checks.

**Acceptance criteria**

The guard catches stale cache-key drift without blocking unrelated changes.

### PR 5: Converter quickref CSS extraction

**Scope**

Move embedded quickref CSS into static CSS file.

**Files**

- `artifacts/api-server/src/routes/converter-quickref.ts`
- `artifacts/api-server/static/converter-quickref.css`

**Checks**

```bash
pnpm --filter @workspace/api-server run test:accessibility
pnpm --filter @workspace/api-server run test:smoke-critical
```

**Rollback risk**

Medium because route rendering and print CSS may regress.

**Acceptance criteria**

Quickref page looks and prints unchanged.

### PR 6: Design-token consolidation groundwork

**Scope**

Add token map and consolidate one low-risk component area.

**Files**

- `docs/design-token-map.md`
- `artifacts/api-server/static/drug-guide.css`
- `docs/current-design-system.md`

**Checks**

```bash
pnpm --filter @workspace/scripts run design:audit
pnpm --filter @workspace/api-server run test:layout-bugs-fast
```

**Rollback risk**

Medium.

**Acceptance criteria**

No visible regressions and token plan is clear.

### PR 7: CSP inline-style reduction batch

**Scope**

Reduce a defined set of low-risk inline styles. Do not tighten CSP yet unless audit proves safe.

**Files**

- `artifacts/api-server/static/drug-guide.js`
- `artifacts/api-server/static/drug-guide.css`
- `artifacts/api-server/src/app.ts` only if policy changes are justified

**Checks**

```bash
pnpm --filter @workspace/scripts run security:csp-audit
pnpm --filter @workspace/api-server run test:design
```

**Rollback risk**

Medium to high depending on inline style area.

**Acceptance criteria**

Reduced inline-style inventory without design regression.

### PR 8: Maintainability extraction batch

**Scope**

Extract patient-context helpers after test coverage exists.

**Files**

- `artifacts/api-server/static/drug-guide.js`
- new `artifacts/api-server/static/drug-guide-patient-context.js`
- `artifacts/api-server/clinical-drug-guide.html`
- tests

**Checks**

```bash
node --check artifacts/api-server/static/drug-guide.js
node --check artifacts/api-server/static/drug-guide-patient-context.js
pnpm --filter @workspace/api-server run test:unit
pnpm --filter @workspace/api-server run test:smoke-critical
```

**Rollback risk**

Medium because script ordering and globals can break.

**Acceptance criteria**

Behaviour unchanged and helper logic is tested.

## 12. Verification command matrix

| Change type | Required commands | Notes |
|---|---|---|
| Any `drug-guide.js` edit | `node --check artifacts/api-server/static/drug-guide.js` | Fast syntax gate |
| Patient-context logic | `pnpm --filter @workspace/api-server run test:unit` | Add renal tests first if missing |
| Overlay/accessibility changes | `pnpm --filter @workspace/api-server run test:accessibility` | Patient, palette, favourites, quick prescribing, compare |
| Core UI flow changes | `pnpm --filter @workspace/api-server run test:smoke-critical` | Minimum browser flow gate |
| Mobile/layout changes | `pnpm --filter @workspace/api-server run test:layout-bugs-fast` | Use focused viewports |
| CSS/design token changes | `pnpm --filter @workspace/scripts run design:audit` | Add browser layout check if visual output changes |
| Quickref changes | `pnpm --filter @workspace/api-server run test:accessibility` | Include manual print preview |
| Static cache guard | `node scripts/check-static-cache-keys.mjs` | Add negative test manually |
| Broad pre-merge gate | `npm run check:quick` | Use after small PRs |
| Release candidate | `npm run final:preflight` | Do not claim passed unless run |

Suggested full command set after the first implementation batch:

```bash
node --check artifacts/api-server/static/drug-guide.js
pnpm --filter @workspace/api-server run test:unit
pnpm --filter @workspace/api-server run test:accessibility
pnpm --filter @workspace/api-server run test:smoke-critical
pnpm --filter @workspace/api-server run test:layout-bugs-fast
npm run check:quick
```

If Playwright browsers or dependencies are unavailable, record the limitation and complete manual QA.

## 13. Manual QA checklist

### Patient context renal calculation

- Open `/#acamprosate`.
- Open Patient panel.
- Enter age, sex, weight and serum creatinine.
- Confirm CrCl is calculated.
- Confirm copy says `CrCl ≈ X mL/min by Cockcroft-Gault`.
- Confirm no eGFR label is shown for calculated CrCl.

### Manual eGFR override

- Enter manual eGFR.
- Confirm manual eGFR is labelled `eGFR`.
- Confirm any eGFR-based matching depends on manual eGFR, not calculated CrCl.

### CrCl-only matching

- Use fixture/known drug rows with CrCl metadata.
- Confirm calculated CrCl can trigger CrCl-specific matches.

### eGFR-only matching

- Use fixture/known drug rows with eGFR metadata.
- Confirm calculated CrCl alone does not trigger eGFR-specific matches.

### Sex toggle keyboard use

- Open Patient panel with keyboard only.
- Tab to sex buttons.
- Select M, F and Not specified.
- Confirm selected option has `aria-pressed="true"`.

### Validation errors

- Enter invalid age, weight, SCr, eGFR and QTc values.
- Confirm field-level error text appears.
- Confirm invalid fields have `aria-invalid="true"`.
- Confirm Apply is disabled while invalid.

### Search palette

- Open with Cmd/Ctrl-K.
- Search by medicine name, indication and mechanism.
- Confirm footer count is accurate.
- Confirm keyboard navigation still works.

### Favourites

- Add/remove favourite.
- Confirm hero button accessible label changes.
- Confirm favourites panel updates.

### Compare hash links

- Open a valid compare hash.
- Open an invalid compare hash.
- Confirm invalid link shows recovery state and search action.

### Mobile 320 px

- Drug page has no horizontal overflow.
- Patient panel remains usable.
- Compare view remains usable.
- Mobile dock and compare bar do not cover critical controls.

### Mobile 390 px

- Repeat key patient, search, favourites and compare flows.

### Desktop 1280 px

- Drug detail layout remains readable.
- Decision panel remains aligned and sticky behaviour is correct.

### Reduced motion

- Emulate reduced motion.
- Confirm smooth scroll paths use immediate behaviour.

### Converter quickref

- Open `/api/converter-quickref`.
- Confirm layout unchanged.
- Confirm print preview is usable.

### Console

- No uncaught runtime errors.
- No broken asset requests.
- No failed fetches outside intentional failure tests.

## 14. Do-not-change list

Do not change these yet:

- No broad visual redesign.
- No app framework change.
- No migration to React or another frontend framework.
- No clinical content rewrites to compensate for UI logic bugs.
- No unsafe CSS deletion.
- No deletion of legacy CSS token aliases without baselines.
- No CSP tightening before inline styles are removed or safely constrained.
- No new dependencies without explicit justification.
- No database index additions without scale/query evidence.
- No large `drug-guide.js` split before tests exist.
- No modification of admin auth semantics while adding logs.
- No logging of secrets, tokens, request authorisation headers or future patient-identifying data.
- No change to localStorage keys unless migration is explicitly planned.
- No breaking change to `/api/drugs/categories` while the SPA still depends on it.

## 15. Final acceptance criteria

The implementation is ready when:

- Renal context distinguishes eGFR, CrCl and SCr correctly.
- CrCl is never labelled as eGFR.
- Calculated CrCl does not satisfy eGFR metadata rules.
- Manual eGFR satisfies eGFR metadata rules.
- Calculated CrCl satisfies CrCl metadata rules.
- Patient sex toggle exposes selected state accessibly.
- Patient validation errors are field-associated.
- Invalid compare links recover gracefully.
- Search counts are accurate for the label used.
- Boot error copy is production-safe.
- Favourite accessible labels are action-specific.
- Reduced motion is respected consistently.
- Converter quickref still renders and prints correctly after CSS extraction.
- Static asset cache drift is guarded.
- CSP is not weakened, and inline-style reduction is measured before policy tightening.
- Admin mutation logs are useful and do not leak secrets.
- Invalid patient metadata is caught before release.
- No high-risk accessibility regressions remain.
- No major mobile layout regressions remain.
- Relevant checks pass or unavailable checks are explicitly documented.
- Manual QA passes across patient panel, search, favourites, compare, mobile and quickref flows.
- The app remains visually consistent, clinically usable, and aligned with the current design direction.
