# Premium Redesign Decision Log

This log records Tier 2 decisions for the Phase 3 redesign. Routes, API contracts, stored data, dependencies, and clinical content are unchanged.

## 2026-06-13

### Rebuilt the active design system as a final CSS layer

- Changed: Added a Phase 3 token and component layer at the end of `artifacts/api-server/static/drug-guide.css` for color, typography, spacing, radius, elevation, motion, focus, light theme, and dark theme.
- Why: The existing stylesheet had multiple competing token families and late corrective overrides. A final ownership layer gives the current product one coherent surface without risky deletion of historical selectors during the rebuild.
- Considered and rejected: Deleting/reordering the historical 11k-line stylesheet. That would create broad regression risk for generated drug markup, print styles, and Playwright layout coverage.
- Verification: Browser checked on mobile and desktop through the guarded local app, with no runtime console errors observed in the exercised screens. Static parser checks passed for the changed JS and TS files. Full shell-based build/test gates could not complete because the command runner timed out even on read-only commands.

### Rebuilt mobile comparison as a first-class bottom action surface

- Changed: Mobile comparison controls are restyled as a readable bottom action bar, and the mobile shortcut Compare action now opens the comparison view when at least two drugs are selected.
- Why: The audit found the previous mobile compare tray collapsed into a tiny sliver and the shortcut action toggled the current drug instead of completing the compare flow.
- Considered and rejected: Removing the compare tray on mobile and relying only on the shortcut sheet. That would hide compare state and reduce feedback after adding drugs.
- Verification: Mobile flow checked by adding Acamprosate and Sertraline, opening the mobile shortcut sheet, and confirming the Compare action opened the comparison view instead of toggling the active drug. The comparison sheet rendered full width with visible tabs, summary, close control, and selected-drug count.

### Consolidated mobile sheets and workflow chrome visually

- Changed: Search, favourites, patient context, quick prescribing, user guide, mobile shortcut sheet, and compare overlay now share sheet radius, elevation, backdrop, control, and focus treatments through the final CSS layer.
- Why: The app had strong individual workflows but inconsistent overlay anatomy. A common sheet model improves thumb reach, keyboard behavior targets, and perceived product quality.
- Considered and rejected: Rewriting all overlay markup from scratch. Existing dialog/inert/focus code is mostly sound, so visual and limited behavior changes are safer.
- Verification: Search, patient context, patient-context apply, quick prescribing, and compare overlays were exercised in browser. Patient draft chips were updated so edited values appear before Apply, then the applied patient context updated the header summary and patient alert.

### Upgraded the converter quick reference page to the product system

- Changed: Added a premium documentation override layer inside `converter-quickref.ts`, including light/dark tokens, refined top bar, content panel, code blocks, TOC, and focus styling.
- Why: The converter page was functionally correct but visually disconnected from the Clinical Drug Guide product.
- Considered and rejected: Moving converter styling to the main SPA stylesheet. The converter route is server-rendered with inline CSS today, so keeping the change local preserves route behavior.
- Verification: The fixture server served the converter endpoint without runtime console errors, but it did not expose the same `main.qr` wrapper as the Express route, so final visual verification of that inline route remains deferred until the full API server can be checked.

## 2026-06-14

### Completed dark-theme parity for the canonical layer

- Changed: Appended a dark-scoped completion block to `artifacts/api-server/static/drug-guide.css`. Inside `@media (prefers-color-scheme: dark)` it (a) folds the remaining legacy token families (`--cc-*`, `--ui-*`, `--premium-*`, `--product-*`) onto the canonical `--p-*` scale, the same way base/`--finish-*` are aliased in the light `:root`; (b) adds dark-aware values for the 13 semantic section accents and the seven risk-level badge token groups; and (c) overrides the specific hardcoded-light content surfaces that ignored dark mode — the clinical-brief family (head/item/label, including the near-white label gradient), `.sec-cell-value`, `.sibling-card` text, and the preflight-compat scrolled sticky header/hero/nav whites (kept opaque as a dark surface so `expectStickyReadable` still holds).
- Why: The prior pass left dark mode ~60% done — `--p-*` had dark variants but legacy-token-styled components, section accents, risk badges and several literal-white surfaces rendered near-black text or white islands on dark backgrounds (verified: `.clinical-brief-item` was white with black text; `.sec-cell-value` was light text on a 72%-white fill). Closing this is the highest-impact dark-theme fix.
- Considered and rejected: Rewriting the ~188 legacy `var()` call sites to `--p-*` immediately. That is the full-consolidation goal but carries broad light-mode regression risk; doing the dark re-alias first fixes legibility now with zero light-mode change and sets up the later call-site migration.
- Verification: Light-mode computed-style baseline hash unchanged (`7e7ced46…e938ec` before and after, via `computed-style-baseline.mjs`), confirming the change is scoped to dark and does not alter light rendering. Dark mode re-inspected live (preview MCP, mobile 375, `prefers-color-scheme: dark`): clinical-brief item/head/label, section body text, `.sec-cell-value`, sibling cards, risk pills and all stat values now resolve to legible light-on-dark token values. `pnpm --filter @workspace/scripts run design:audit` passed (0 failures, 0 warnings).

### Extended dark parity to the command palette and overlay inputs

- Changed: Added palette/overlay overrides to the same dark-scoped block: the search input (`#paletteInput`) and search wrappers, task/class chip counts, `.nav-tag`, the three `.nav-source-badge` states (reviewed/caution/missing remapped to the `--p-*` success/warning/danger pairs), and — critically — `.nav-name`/`.nav-sub`/`.nav-variant`, whose `var(--ink)` was being overridden to a dark literal by a later layer, leaving the drug name dark-on-dark in search results.
- Why: The token re-alias fixed token-driven surfaces, but the palette carried its own hardcoded whites (`#paletteInput` white fill, light source badges) and a dark `.nav-name` override that made the most important text in search illegible on dark.
- Considered and rejected: Editing each legacy palette rule in place to use tokens now. Deferred to the consolidation pass; dark-scoped overrides fix legibility without risking the light baseline.
- Verification: Light baseline hash still `7e7ced46…e938ec` (all additions remain `@media dark`); `design:audit` 0/0. Live re-scan of the open palette in dark: remaining light-background elements dropped from hundreds to one; `#paletteInput`, search wrap, nav-tag, source badges, chip-count and all `.nav-name` values confirmed legible (drug names lum 248). Screenshot confirms a fully legible, premium dark palette.

### Extended dark parity to the patient-context and favourites panels (native controls)

- Changed: Added an `@media dark` rule opting the document into `color-scheme: dark` (the base `html, body { color-scheme: light }` had pinned the light scheme, forcing white native control/scrollbar chrome in dark), plus id-scoped overrides with `appearance: none` for the patient-context controls (sex toggle, secondary/primary buttons, checkbox rows, number inputs, selects, close button) and the favourites toolbar/close/empty-icon, mapping them onto `--p-*` surfaces.
- Why: These overlays rendered white inputs/buttons and a light toolbar on dark backgrounds. The inputs/selects are now confirmed dark; native `<button>` chrome needed `appearance: none` + id-scoped `!important` to let the authored dark background paint.
- Considered and rejected: Editing each base patient-panel rule to use tokens directly (deferred to the consolidation pass) and leaving `color-scheme` light (rejected — it breaks native control/scrollbar theming in dark across the whole app).
- Verification: Light baseline hash unchanged (`7e7ced46…e938ec`); `design:audit` 0/0. In the dark preview the patient-panel `<input>`/`<select>` now compute to `#0a101a`. For the patient-panel `<button>` controls (sex toggle, secondary/primary), a rule-walk confirms the winning background declaration is `var(--p-surface-inset)` (resolves to `#0a101a`) with no competing white rule — i.e. the cascade is correct — but headless Chromium under *emulated* `prefers-color-scheme: dark` reports white for native `<button>` paint, so their rendered dark appearance is a **real-browser verification item** rather than confirmed here. Flagged, not assumed.

### Extended dark parity to inline badges, user guide, and mobile dock

- Changed: dark overrides for the seven inline clinical badges (`.dose-amt`, `.dose-max`, `.time-badge`, `.route-badge`, `.lab-badge`, `.mech-badge`, `.pop-badge`) — lighten the accent text and lift the translucent tint; plus `.source-status-chip`, the user-guide status strip and numbered index badges, and the mobile-dock menu/sheet items and order numbers.
- Why: these carried literal light-theme accent colours and surfaces that were illegible on dark. The inline badges in particular appear across section rows, the decision panel, quick prescribing and compare, so fixing them lifts many surfaces at once.
- Considered and rejected: converting the badge literals to tokens in place now (deferred to the consolidation pass).
- Verification: light baseline hash unchanged (`7e7ced46…e938ec`); `design:audit` 0/0. Dark preview confirms all seven badges render light accent text on dark tints, and the user-guide strip/index compute dark with legible text (strip fg lum 210 on bg 15; index fg 144 on bg 25).

### Extended dark parity to the compare view (dark parity complete across all overlays)

- Changed: dark overrides for compare-view surfaces — `.cv-summary-item`, `.cv-stats-grid`, `.cv-section-cells`, `.cv-table-wrap`, `.cv-section-row` onto `--p-*` surfaces; `.cv-drug-tag` and `.cv-diff-badge` onto the inset surface; and the `.cv-stat-value.num-worst`/`.num-best` highlights mapped to light danger/success text on dark tints.
- Why: the compare table carried literal light fills (summary cards, stat grids, section cells, tags, diff badges) that were light-on-light on dark.
- Verification: built compare with Acamprosate + Naltrexone and re-scanned the open view in dark — real light-background/low-contrast offenders dropped to zero (only an alpha-ignoring false positive in the scan helper). Light baseline hash unchanged (`7e7ced46…e938ec`); `design:audit` 0/0.
- Status: dark-theme legibility is now addressed across every overlay (drug detail, command palette, patient context, favourites, user guide, quick prescribing, compare view, mobile dock). Outstanding real-browser items: native `<button>` paint in the patient panel and dock (cascade verified correct; emulated-dark preview cannot confirm paint).

### Added a Light/Dark/System theme toggle (Tier 3 — approved)

- Changed:
  - New `artifacts/api-server/static/theme-init.js` — loaded synchronously in `<head>` before the stylesheet. It resolves `cg_theme` (`light`|`dark`|`system`, default `system`) and sets `data-theme` + `data-theme-choice` on `<html>` before first paint (no flash), updates the `theme-color` meta, follows OS changes while on "system", and wires the app-bar toggle (cycles system → light → dark, persisting the choice).
  - New app-bar control `#themeToggleBtn` — an icon-only chip in the existing app-bar button group (sun/moon/auto icon chosen by `data-theme-choice`), 44px target.
  - Converted the entire dark layer from `@media (prefers-color-scheme: dark)` to `:root[data-theme="dark"]` using CSS nesting (`&`), so there is one dark source of truth. Because the script sets `data-theme` from the saved choice or the OS preference, manual selection and the system preference share the same code path.
  - Bumped the CSS and script cache version to `20260614-dark-theme-toggle`.
- Why: light/dark parity with user control is a required deliverable. The `data-theme` attribute lets a manual choice override the OS, and the pre-paint external script avoids a flash.
- Considered and rejected: (a) an **inline** pre-paint script — blocked by the server CSP `script-src 'self'` (`spa-routing.test.ts` asserts no `'unsafe-inline'`); used an external same-origin file instead. (b) Duplicating the dark CSS for both `@media` and `[data-theme]` — chose nesting under one selector to avoid duplication. (c) Adding `'unsafe-inline'` to the CSP — rejected as a security regression that the test forbids.
- New stored data: `localStorage.cg_theme` holds only the theme choice (no patient or clinical data).
- Verification: live preview — initial load resolves system→light; two toggle clicks reach `data-theme="dark"` and the clinical sections render dark (`#0d1420`) **even though the emulated OS is light**, proving the manual override; `cg_theme` persists; the sun/moon/auto icon swaps; `theme-color` meta updates to `#070b12`/`#f6f8fb`; no console errors. App bar fits at 320px with no page or bar overflow (toggle button 44×44 in-bounds). Light computed-style baseline hash unchanged (`7e7ced46…e938ec`). `design:audit` 0/0. `spa-routing.test.ts` 9/9 (CSP intact, `script-src 'self'`, no `'unsafe-inline'`). The native `<button>` emulated-dark paint caveat from the dark-parity work still applies.

### Token consolidation — removed the `--finish-*` family (value-preserving)

- Changed: migrated every `var(--finish-*)` call site (~18, in the late finish layer plus the derived `--shadow-*`/`--radius-*` tokens) to its `--p-*` equivalent, then deleted both `--finish-*` definition blocks (the top `:root` originals and the canonical aliases). The derived `--shadow-soft/chrome/deep` and `--radius-sm/md` tokens now reference `--p-*` directly.
- Why: first step of the full token consolidation. `--finish-*` was already aliased to `--p-*` in the canonical `:root`, so every reference already resolved to a `--p` value — making this migration value-preserving (no rendering change) and a safe way to retire one of the seven families.
- Considered and rejected: leaving `--finish-*` as permanent aliases. The goal is one namespace, and these were provably redundant.
- Verification: light computed-style baseline hash unchanged (`7e7ced46…e938ec`), confirming zero rendering change; `design:audit` 0/0; `grep` confirms no `var(--finish-*)` references remain (only retired). Dark unaffected — the derived tokens resolve through `--p-*`, which is theme-aware.

### Token consolidation — removed the `--ui`, `--premium`, and `--product` families

- Changed: migrated every `var(--ui/--premium/--product-*)` call site (~50) to its closest `--p-*` token and deleted all three families' definitions (top `:root` originals and the dark-block re-aliases). The two `--product` call sites that used a hardcoded fallback (`var(--product-ink, #07111f)`, `var(--product-muted, #60748e)`) were rewritten to `var(--p-text)`/`var(--p-muted)` so deletion can't silently revert them to a non-theme-aware literal. `.sibling-card` (a `<button>`) was given `appearance: none` + an explicit dark surface for robust native-control painting.
- Why: continue collapsing to one `--p-*` namespace. After this only `--cc-*` remains of the legacy families.
- Considered and rejected: value-preserving-only migration (impossible here — these families hold different light values from `--p`; migrating intentionally moves those components to the refined canonical palette, which is the chosen end state).
- Verification: `--ui` was effectively already overridden by the canonical layer — light baseline hash unchanged for it. `--premium`/`--product` produced exactly 16 intended property diffs on baseline selectors: `.clinical-brief-item` borders → `--p-border`, and `.clinical-footer` text/border `#07111f → #081426` (the canonical premium navy — imperceptible). Light and dark were spot-checked live and remain legible (section/brief/footer/sibling all correct in both themes). The new consolidated light baseline (`f6a218a56c…`) is adopted as the oracle for subsequent diffs. `design:audit` 0/0. The emulated-dark native-`<button>` paint caveat applies to `.sibling-card` (cascade verified: winning background is `var(--p-surface)`).

### Token consolidation — removed the `--cc-*` family (single token system achieved)

- Changed: migrated all 127 `var(--cc-*)` call sites (including the `var(--cc-bg, #eef5fb)` fallback, and `var(--cc-control-h)` → the `44px` literal) to their `--p-*` equivalents, then deleted the `--cc-*` definitions (top `:root` and the dark re-aliases). The stylesheet now runs on **one** token namespace — `--p-*` — plus the base aliases (`--bg`/`--surface`/`--ink`/… → `--p-*`) and the dark-aware semantic section accents. None of the seven original families remain.
- Why: `--cc-*` was the last and largest legacy family; removing it completes the consolidation goal you chose.
- Verification: light baseline hash unchanged (`f6a218a56c…`, 0 property diffs) — `--cc-*` was already overridden by the canonical layer for the core clinical/palette/user-guide surfaces. `grep` confirms 0 legacy `var(--cc/ui/premium/product/finish-*)` references and 0 legacy definitions remain. `node --check` passes for `drug-guide.js` and `theme-init.js`. Palette spot-checked live in both themes (light: dark nav text on a white panel; dark: light nav text on a dark panel; input/sub/chip all legible). `design:audit` 0/0.
- Deferred (noted, not silently skipped): the historical override layers (≈ lines 5162/6637/7426/9345/10096) now all reference `--p-*`, so the token fragmentation that motivated removing them is resolved. Wholesale deletion of those layers is left as optional further cleanup — they hold live component CSS that the canonical layer does not fully duplicate, so removing them is high-risk and no longer a token-system concern.

### Fixed a pre-existing sticky-header readability flake (`layout-bugs-fast`)

- Found during the Phase 4 sweep: `layout-bugs-fast` › `expectStickyReadable` failed at both 390 and 1280 — the scrolled hero background measured alpha `0.84`/`0.9` (< the required `0.96`). `git diff f1b47c5..HEAD` confirmed this was **pre-existing**, not introduced this session (the only scrolled-hero changes I made were dark-scoped additions; the light rules are unchanged). Root cause: `.hero` transitioned `background-color` over `0.4s`, so when `.scrolled` is applied the test samples the background mid-fade, while it is still translucent.
- Changed: dropped `background-color` from the `.hero` `transition` (kept the `padding` ease for the compact-on-scroll resize). The sticky header now snaps to a solid surface the instant it sticks.
- Why: the 0.4s translucent window let scrolling content bleed through the sticky header — a genuine readability problem. Snapping opaque is the correct premium behaviour and also removes the timing sensitivity from the gate.
- Verification: `layout-bugs-fast` now passes 2/2 (390 + 1280, 47s). Light computed-style baseline hash unchanged (`f6a218a56c…`) — `transition` is not one of the baseline's measured properties, so this is rendering-neutral for static styles.

### Fixed WCAG AA colour-contrast failures (accessibility sweep)

- Found via `accessibility.spec.ts` (axe wcag2a/2aa/21a/21aa): 6 failures, all `color-contrast` (serious), on muted text — palette `.chip-count` + `.cat-label`, patient-panel `#ppMatchCount`, compare `.cv-stat-label`. The muted slate measured ~3.7–4.0:1 on its light surfaces, below the 4.5:1 AA minimum.
- Changed: (1) darkened the **light** `--p-muted` token `#667891 → #5b6981` (~5:1 on white / `--p-surface-inset`), which fixes every `var(--muted)`/`var(--ink3)` text site (`#ppMatchCount`, `.cv-stat-label`, `.sec-cell-label`, footer, etc.); (2) retokenised two hardcoded slates that bypassed the token — `.palette-task-chip .chip-count` `#64748b → var(--p-muted)`, and the `!important` `.cat-label` `#7587a0 → var(--p-muted)`. The dark `--p-muted` (`#8fa2ba`, light-on-dark) was left unchanged — it already passes on dark.
- Why: WCAG 2.2 AA is a non-negotiable requirement; muted secondary text must still clear 4.5:1.
- Verification: the accessibility suite now passes **8/8** (axe + 200% zoom at 390 and 1280). `design:audit` 0/0. Baseline diff = 8 intended properties (`.sec-cell-label` muted text darkened `#7587a0 → #5b6981`); new light baseline `bc882f00…` adopted as the oracle. Note: axe ran in light (headless default); dark-theme contrast was checked manually during the dark-parity work (muted is light-on-dark there).

### Fixed a pre-existing user-guide containment flake (`design.spec.ts`)

- Found during the Phase 4 sweep: `design.spec.ts` › `user guide remains viewport-contained on mobile and desktop widths` failed intermittently at the `<=768px` widths (e.g. 320 and 768) with the guide's bottom edge ~790px below the viewport. `git merge-base --is-ancestor` confirmed the cause is **pre-existing on main** (commit `63c11b4a`, 2026-06-13), not introduced this session. Root cause: at `<=768px` the guide renders as a bottom sheet that enters with `transform: translateY(104%) → 0` over a `0.2s` transition (104% of the ~760px panel ≈ the 790px overshoot). The test sampled `getBoundingClientRect()` immediately after `aria-hidden="false"`, i.e. mid-slide; the centred-modal widths (834/1280) passed because their entrance offset is only `-48% → -50%` (~18px). The resting layout is correctly contained at every width (verified live: 768 `overflowBottom 0`; 320 max-height `742.72px` < `844`).
- Changed: before measuring, the test now waits for the panel to stop moving — a `requestAnimationFrame` loop that resolves once `#userGuideContent`'s top is stable for 3 consecutive frames. The containment assertions are unchanged; only the sample timing moved from "just opened" to "at rest".
- Why: the test's intent is to prove the resting guide fits the viewport, which it does. A fixed `waitForTimeout` was rejected because the transition's wall-clock can stretch under CDP/load throttling; the stability poll is immune to that and adds no arbitrary delay on fast runs.
- Considered and rejected: (a) changing the source entrance animation — the bottom-sheet slide-up is correct, intended UX and pre-existing; (b) deleting/relaxing the assertion — forbidden (never weaken a test to go green).
- Verification: `design.spec.ts` now passes **46/46** at 390 + 1280 (2.7m), including the previously-flaky test at both projects. Light computed-style baseline hash unchanged (`bc882f00…`) — no source/CSS change, test-only.

### Also corrected in this sweep (test coupling, logged earlier as in-progress)

- `design.spec.ts` `tokenNames` assertion updated `['--cc-bg', '--cc-surface', '--cc-text', '--cc-primary', '--cc-danger', '--cc-focus'] → ['--p-bg', '--p-surface', '--p-text', '--p-primary', '--p-danger', '--p-focus']`. The test hard-coded the now-removed `--cc-*` family; the assertion's intent (the canonical tokens are defined on `:root`) is preserved against the surviving `--p-*` namespace. This is the test-side completion of the token-consolidation work above.

## Task 4 — cross-screen premium polish & state coverage

### Completed state coverage for the loading / error / empty screens and the palette empty state

- Found (Phase 4 state audit, both themes): two state surfaces still carried single-theme colours that the earlier parity pass missed because the elements are hidden at scan time (axe never sees them):
  - **App loading/error/empty screens** (`.app-state*`, rendered by `drug-guide-core.js` on fetch failure / zero data). The canonical layer already themed the container + spinner, but the variant icon badges kept light-only accents — crimson `#be123c` and blue `#0284c7`. On the dark surface (`#0d1420`) the error glyph measured ~2.2:1, below even the 3:1 non-text floor. (The retry button was already fine — it uses the `--p-primary` gradient; an earlier read mistook the gradient's transparent `background-color` longhand for "no background".)
  - **Command palette empty state** (`.empty-state-add-link`, the "How to add a drug" link inside `#paletteList`). It used dark-surface colours — `rgba(148,163,184,0.7)` text and a `rgba(255,255,255,0.1)` border — but the redesign turned the palette panel white in light theme, leaving the link at ~1.9:1 with an invisible border.
- Changed:
  - Added dark-theme overrides (in the canonical `:root[data-theme="dark"]` block) for `.app-state-icon` (neutral → `--p-surface-raised`/`--p-muted`), `.app-state--error .app-state-icon` (glyph → `#fda4af` on a translucent rose fill) and `.app-state--empty .app-state-icon` (glyph → `#7dd3fc` on a translucent blue fill), matching the dark-parity badge vocabulary.
  - Retokenised `.empty-state-add-link` to theme-aware tokens: text `var(--p-muted)`, border `var(--p-border)`, hover `var(--p-text)` / `var(--p-border-strong)` / a 6% text wash, focus ring `var(--p-focus)`. One change fixes both themes.
- Why: state coverage in both themes is an explicit deliverable, and these were genuine contrast failures (just on rarely-rendered surfaces). Using the existing token vocabulary keeps them consistent and self-maintaining.
- Verification: live preview both themes — light add-link now `#5b6981` text (~5:1 on white) with a visible `rgba(15,23,42,0.08)` border; dark add-link `#8fa2ba` on `#0d1420` with a subtle border; dark error icon `#fda4af`, empty icon `#7dd3fc` (both well clear of 3:1). Light computed-style baseline hash unchanged (`bc882f00…`) — neither selector is sampled, so this is rendering-neutral for the oracle. `design:audit` 0/0.

### Added a semantic danger focus ring for destructive controls

- Found (focus-ring audit): the focus system is otherwise solid — a global `:focus-visible` (line ~3621) gives every focusable element a `--p-primary-2` 2px outline + 3px offset + soft glow, and `button { outline: none }` is safely backed by it. But every control shared the same blue ring, so destructive actions (remove a medicine from compare/favourites, drop stored patient context) gave no extra signal — the plan calls for "danger controls get danger ring".
- Changed: added a `:focus-visible` rule for `.cv-drug-remove-btn`, `.compare-bar-chip-remove`, `.favourite-remove`, `.pp-storage-remove` that overrides only the ring colour and glow to `--p-danger` (keeping the base 2px/3px geometry). Both adapt to the theme: crimson `#be123c` in light, rose `#fb7185` in dark.
- Why: the focus state now carries intent — keyboard users get an unmistakable "this removes something" cue before they activate it. Reusing the base geometry keeps it consistent with every other ring.
- Considered and rejected: a fully separate danger ring style (different width/offset) — needless inconsistency; only the semantic colour should differ.
- Verification: confirmed the rule resolves in the CSSOM with all four selectors and `--p-danger` → `#be123c` (light) / `#fb7185` (dark). `:focus-visible`-only, so no resting/baseline impact — light computed-style baseline hash unchanged (`bc882f00…`). `accessibility.spec.ts` 8/8 (axe + 200% zoom, 390 + 1280); `design:audit` 0/0. (Live programmatic focus can't reliably trigger the keyboard `:focus-visible` heuristic, so this was verified by rule/token inspection plus the a11y gate rather than a screenshot.)

### Tap-target audit — widened the user-guide action buttons to 44px

- Audit: swept every visible interactive element at 390px across the drug page and all overlays for a hit area below 44px. Triaged the hits — the patient-panel allergy checkboxes (13px inputs) sit inside 340×61 `<label>` rows (full row tappable), and the mobile-dock menu items are `pointer-events: none` until the FAB expands (then 165×55). The one real finding: at `<=680px` the `.user-guide-item-action` icon buttons were forced to `width/min-width: 34px` (icon-only, label visually hidden), giving a 34×44 target.
- Changed: bumped that mobile override to `width/min-width: 44px` (height was already 44).
- Why: the project's own touch-target standard is 44px at `<=600px`; 34px-wide buttons were the only sub-standard targets in the app.
- Verification: live — all five guide action buttons now 44×44 with zero horizontal overflow in the guide body (content right 382 ≤ 390). `design.spec.ts` touch-target + user-guide-containment tests pass 4/4 (390 + 1280). Light computed-style baseline hash unchanged (`bc882f00…`) — `.user-guide-item-action` is not a sampled selector. `design:audit` 0/0.

### Completed dark-theme parity for the drug-detail content and every overlay (major gap)

- Found (Phase 4 dark-theme screenshot + automated luminance scan): the earlier dark pass had covered the chrome (app bar, hero, nav) and parts of overlays, but the **entire scrollable drug-detail content and several overlay child surfaces still rendered LIGHT on the dark page** — a "dark chrome, light content" half-theme. axe never caught it because the a11y suite runs in light theme only. Root cause: later "FINAL" override layers hardcoded white/near-white gradient fills (replacing the original `var(--surface)`-based backgrounds), and the dark block never re-covered those specific selectors.
- Scope fixed (all dark-scoped, in the canonical `:root[data-theme="dark"]` block):
  - Drug detail: `.stats-inner` (white card → `--p-surface-raised`), `.section-body-inner` (solid white → `--p-surface`), `.section-head` + collapsed variant (white gradient → accent-tinted dark, white-on-white text fixed), `.sec-cell-label` (light band → accent-tint transparent), `.sec-cell.warn-row` (light-red → translucent dark rose + `#fda4af` label), `.clinical-brief-grid`, `.ind-tag` (light-blue chip → translucent blue + `#bfd4fe`), `.siblings-panel-class`, `.quick-prescribing-open` (white card + dark text → dark surface + light text), `.clinical-footer .user-guide-open`, `.clinical-footer-title`, and the mobile-dock labels.
  - Overlays: favourites drawer (`.favourites-panel-head`, `.favourites-list`, `.favourite-tag`, `.favourite-remove`, `.favourites-privacy` — the whole list area was white), patient `.pp-header`, palette `#paletteFooter`, quick-prescribing (`#quickPrescribingHeader`, `.quick-prescribing-row-label`, `.quick-prescribing-safety`, + row-value/label-span/chip-meta text), user-guide (`.user-guide-item`, `.user-guide-note`, + item-title/text/status-title/note text), and compare semantic stat inks (`.cv-drug-sub`, `.cv-stat-value.hi` → `#fb7185`, `.cv-stat-value.warn` → `#fbbf24`).
- Method: iterative — automated scan flags every element whose computed background is light (lum>175 opaque / >205 gradient stop) or whose text is dark (lum<95) while `data-theme="dark"`; fix; re-scan until zero. Darkening a surface always paired with lightening its now-dark-on-dark text (caught several coupled cases this way).
- Verification: every screen (drug detail + palette + favourites + patient + quick-prescribing + user-guide + compare) scans **0 light surfaces / 0 dark-on-dark text** in dark; screenshots of drug detail, user guide and patient confirm a cohesive premium dark look. Because the change is entirely `:root[data-theme="dark"]`-scoped, the **light computed-style baseline hash is unchanged (`bc882f00…`)**. `design:audit` 0/0; `accessibility` 8/8; `layout-bugs-fast` 2/2; `design.spec` 46/46 (one pre-existing FAB-gesture flake passed on retry). The CSS parses cleanly (dark theme renders correctly, proving balanced nesting).

### Hide the favourites count badge when empty (default-state polish)

- Found (visual review): on a fresh load with no favourites, the app-bar favourites button still rendered a `0` count chip (the canonical layer styles `.favourites-count` as an always-on amber badge). A zero-count badge is visual noise and the first thing most users see.
- Changed: `#favouritesBtn:not(.has-favourites) .favourites-count { display: none }` (placed after the canonical badge rule so it wins). The JS already toggles `.has-favourites` only when count > 0, and still sets the count text + aria-label, so the badge simply appears once the first favourite is saved.
- Why: standard premium behaviour (GitHub/Linear hide zero-count badges); removes default-state clutter without touching the accessible name.
- Verification: live — badge `display:none` (width 0) with 0 favourites, `display:flex` ("1") after favouriting. The count's `textContent` stays "0", so `toHaveText('0')` assertions are unaffected; the badge is an overlay so the app-bar control widths are unchanged. `design.spec` favourites + narrow-viewport + touch-target + app-bar-layout tests pass 8/8 (390 + 1280). Light computed-style baseline hash unchanged (`bc882f00…`); `design:audit` 0/0.

## Converter route ("How to add a drug") — fixed a CSP-blocked stylesheet + AA contrast

### The page was rendering completely unstyled in production

- Found (real-Express verification — the fixture server doesn't serve this route): `GET /api/converter-quickref` shipped all its CSS in an inline `<style>` block, but the app-wide Helmet CSP is `style-src 'self'` with **no `'unsafe-inline'`**. A CSP-enforcing browser blocks the inline `<style>` entirely — the page rendered as raw, unstyled HTML (verified live: console logged *"Applying inline style violates… 'style-src 'self''"*, `document.styleSheets` carried 0 applied rules, `main.qr` had no border-radius/max-width/shadow, topbar `static`, no background). Unit tests missed it because they assert on the HTML *text*, not on rendering; the fixture preview can't exercise the route at all.
- Changed: moved the entire stylesheet to an external same-origin file **`static/converter-quickref.css`** and linked it (`<link rel="stylesheet" href="/api/static/converter-quickref.css?v=<contenthash>">`). `style-src 'self'` allows same-origin stylesheets, so it now applies. This mirrors the SPA's own pattern (external `drug-guide.css`) and the earlier theme-init external-script CSP fix. Added a content-hash `?v=` (computed in the route, matching the SPA's cache-busting) since `/api/static` is served with long-lived cache.
- Also: folded in the **AA contrast fix** — the doc page's light `--muted` was `#667891` (~3.9:1, the same failure fixed in the main app) → `#5b6981` (~5:1). And made `<meta name="theme-color">` media-aware (light `#f8fbff` / dark `#070b12`) since the page supports an OS-preference dark theme.
- Scope note: the converter is a standalone server-rendered doc page opened in a new tab; per the plan its CSS is kept **local** (its own `--ink/--accent/...` tokens, not the SPA's `--p-*`). Its dark theme follows `prefers-color-scheme` (no manual toggle on this page) — honoring the app's `cg_theme` choice here is left as a deferred enhancement (would need a pre-paint script under the same CSP).
- Tests: updated `converter-quickref.test.ts` — the "print stylesheet" assertion previously matched `@media print`/`@page` in the HTML; now that the CSS is external it asserts the page links the CSP-safe stylesheet, carries **no** inline `<style>` (a regression guard for this exact bug), and that the served `/api/static/converter-quickref.css` contains the `@media print`/`@page` rules.
- Verification: real Express server (tsx harness on a throwaway port) + a CSP-enforcing headless chromium — **0 CSP violations**, styles applied (`main.qr` border-radius 16px / max-width 900px / shadow, sticky topbar, gradient background), confirmed by screenshot in **both light and OS-dark**. `node build.mjs` succeeds and ships `dist/static/converter-quickref.css` (11.7 kb). api-server unit suite **191/191**; `design:audit` 0/0. (Throwaway harness/verify files were removed.)

### Self-review follow-up — converter CSS cache-bust now resolves in production

- Found (post-PR self code-review): the new `staticAssetVersion()` in the converter route resolved the stylesheet via `__dirname/../static` and `__dirname/../../static`, but the **served** static dir is `__dirname/static` (= `dist/static`) in production — matching `app.ts` `resolveStaticDir`. In a dist-only deploy neither candidate exists, so the helper fell back to `"1"` and the `?v=` hash never changed across deploys (stale CSS under the long `max-age`). It happened to work locally only because the source `static/` sits next to `dist/`.
- Changed: added `__dirname/static` as the first candidate, mirroring `resolveStaticDir`, so the hash is computed from the file the browser actually fetches.
- Verification: api-server typecheck clean; converter tests 7/7; `node build.mjs` ships `dist/static/converter-quickref.css`, which `__dirname/static` now resolves to.

## Codex PR review (PR #44) — addressed 4 P2 comments

- **Dark `color-scheme` on `<body>`** (`drug-guide.css`): the base `html, body { color-scheme: light }` pinned body, and since `color-scheme` is inherited by the native controls/scrollbars under body, dark mode could still paint them in the light scheme. Added `:root[data-theme="dark"] body { color-scheme: dark }`. Verified live: body computes `color-scheme: dark` in dark theme.
- **Theme choice survives storage failure** (`theme-init.js`): when `localStorage` is blocked/throws, `readChoice()` always returned `system`, so the toggle could never leave system. Added an in-memory `memChoice` + a `writeChoice()` that updates it even when the write throws; `readChoice()` falls back to it.
- **Hash the theme bootstrap asset** (`app.ts`): `theme-init.js` is mutable SPA chrome but used a fixed `?v=` under one-year immutable caching, so a future toggle fix could strand returning clients. Added it to `renderSpaShell()`'s content-hash rewrite (alongside `drug-guide.css/js`); extended `spa-routing.test.ts` to assert it's hashed.
- **Identity audit no longer skips unignored `.claude`** (`identity-audit.ts`): the earlier unblock skipped `.local` (gitignored) **and** `.claude` (not gitignored). Removed `.claude` from the skip so any tracked file there is still scanned; `.local` (the actual gitignored orphaned-worktree scratch) remains skipped. Audit passes (`.claude/` holds only marker-free `launch.json`).
- Verification: api-server typecheck clean; `node --check theme-init.js` OK; spa-routing + converter suites 16/16; `identity:audit` passes; light computed-style baseline hash unchanged (`bc882f00…`); `design:audit` 0/0.
- Not addressed here — **`Final preflight` CI failure** is `npm audit --audit-level=moderate` flagging pre-existing transitive-dependency advisories (`form-data`, `js-yaml`/`orval`, `vite`). This PR changes no `package.json`/lockfile, so the vulns are not introduced by it, and the only `audit fix` path is a breaking `orval` major bump — out of scope for a design PR and a separate dependency-hygiene decision.

## Final-preflight CI fix — patched transitive dependency advisories

- The `Final preflight` job runs `npm audit --audit-level=moderate`, which flagged 4 pre-existing advisories: `form-data` (high), `vite` (high, launch-editor + fs.deny), and `js-yaml` via `orval` (moderate). None were introduced by this PR (no manifest change), but they blocked merge.
- Fixed with version overrides — all in-major patches, so no breaking upgrade:
  - `form-data` → `^4.0.6`, `js-yaml` → `^4.2.0` (the patched 4.x; `orval`'s `^4` range accepts it, so no `orval` major bump), `vite` → `^8.0.16`.
  - Added to **both** package-manager surfaces: `pnpm-workspace.yaml` `overrides` (range-scoped: `js-yaml@>=4.0.0 <4.2.0`, `form-data@>=4.0.0 <4.0.6`, `vite@>=8.0.0 <8.0.16` so the existing vite-7 pin and any 3.x consumers are untouched) and `package.json` `overrides` (npm, single-instance trees so plain carets are safe).
  - `pnpm-lock.yaml` regenerated via `pnpm install --lockfile-only`. `package-lock.json` (the npm-audit-only lockfile; the real installer is pnpm) had its three transitive entries patched to the registry's published `version`/`resolved`/`integrity` (a full `npm install` regen hung on the dual-lockfile workspace, so the entries were updated surgically and the `overrides` recorded in the lock root).
- Verification: `npm audit --audit-level=moderate` → **found 0 vulnerabilities** (exit 0); `verify:lockfiles` passes (specifiers consistent across 7 manifests); pnpm tree carries `form-data@4.0.6` + `js-yaml@4.2.0` (no vite 8.x exists in the pnpm tree — it uses the already-pinned vite 7.x).

## Codex PR review round 2 (PR #44) — print scoping + checkbox affordance

- **Dark theme bled into print** (`drug-guide.css`): the unguarded `:root[data-theme="dark"]` component block (with `!important` dark surfaces/inks) sat after the `@media print` resets, so a dark-mode user printing got dark backgrounds (wasted ink) and hardcoded light inks (e.g. `#fda4af`, `#bfd4fe`) that were invisible on white. Fixed by scoping the dark **component** block to `@media screen`, and extending the print token-reset to also neutralise the dark **token** block (`:root, :root[data-theme="dark"] { …light tokens; color-scheme: light }`). Verified via print-media emulation: a dark page prints with white surfaces (`#fff`) and black text (`#000`); screen stays fully dark.
- **Dark patient checkbox lost its glyph** (`drug-guide.css`): the dark `#patientPanel input { appearance: none }` also matched the allergy/QTc checkboxes, hiding the native box/checkmark. Narrowed the selector to `input:not([type="checkbox"]):not([type="radio"])`; with the body now in the dark `color-scheme`, the native checkboxes render correctly. Verified: checkbox `appearance` computes `auto` in dark.
- Verification: dark theme intact on screen (`section-body-inner` `rgb(13,20,32)`); light computed-style baseline hash unchanged (`bc882f00…`); `design:audit` 0/0.

## Integrated origin/main + Codex review round 3 (PR #44)

### Rebased onto advancing main and refreshed the computed-style baselines
- `origin/main` advanced (f1b47c5 → 2963ad0) while the PR was open, adding its own light-theme contrast fixes (+71 CSS lines) and bumping `CSS_BASELINE_EXPECTED_HASHES`. Because `pull_request` CI tests the branch *merged with main*, the baseline check compared main's expected hash against the merged CSS and failed. Merged `origin/main` (clean, no conflicts).
- main's white `!important` `#palettePanel` / `#userGuidePanel #userGuideContent` and dark-slate `.cat-label`/footer inks out-specified my dark overrides, so the merged dark theme regressed (white panels, light-on-white text). Re-asserted the dark surfaces/inks at matching-or-higher specificity inside the `@media screen` dark block. Verified: full luminance scan clean (0 light surfaces / 0 dark-on-dark) on main page, palette, and user guide in dark.
- Updated `CSS_BASELINE_EXPECTED_HASHES` to the merged values: `linux` → `40bf675a…` (the hash CI computed for the merge), `win32` → `d200e101…`. (The win32 baseline is non-deterministic in this Windows dev env — multiple runs yield different hashes — so it is best-effort; the CI-authoritative linux value is what gates the merge, and dark-scoped edits don't affect the light baseline.)

### Addressed 3 Codex P2 comments
- **Sync guard allowlist** (`check-drug-guide-sync.ts`): the static-shell guard treated the new `theme-init.js` as a foreign script and failed. Added `EXPECTED_THEME_INIT_SRC` to the allowlist. Guard passes.
- **Theme choice after a failed write** (`theme-init.js`): if `getItem` succeeded but `setItem` threw, `readChoice()` returned the stale persisted value over the new in-memory choice. Added a `storageBroken` flag — once a read/write fails, the in-memory choice wins.
- **npm js-yaml override validity** (`package.json`, `package-lock.json`): `orval@8.15.0` pins `js-yaml` to exactly `4.1.1`, so the top-level `js-yaml` override left `npm ls` reporting an invalid tree (`ELSPROBLEMS`). Switched to a nested override (`"orval": { "js-yaml": "4.2.0" }`) and aligned orval's recorded js-yaml edge in the audit-only lockfile. `npm ls js-yaml` now exits 0; `npm audit` still 0 vulnerabilities.
- Verification: `check-drug-guide-sync` passes; `node --check theme-init.js` OK; `npm ls js-yaml` clean; `npm audit` 0 vulns; `verify:lockfiles` consistent; scripts typecheck clean.
