# Current Design System

Baseline branch: `codex/css-design-consolidation-prep`

Pre-cleanup baseline HEAD: `96cc50417226ee827637b317655fd0d2781ef712`

Status: current rendered UI is the design source of truth. This document is a consolidation reference for the implemented V1 decision-workspace layout. CSS that is unclear, cascade-sensitive, dynamically driven, or only partly understood should be marked `investigate`, not deleted.

> **Note**: Historical extraction notes and design comments are archived in `docs/archive/extraction-report.md`. This document supersedes those notes and should be used as the definitive reference for the current design.


## Scope

This design-system reference covers the implemented Clinical Drug Guide SPA and the secondary converter quick reference page. It is intended to guide later CSS consolidation passes without changing visible design, clinical content, routes, storage keys, clipboard payloads, or interaction behaviour.

Generated build outputs, reports, browser artifacts, coverage folders, Playwright result folders, `node_modules`, and local cache folders are not source-of-truth styling inputs.

## App Structure And Runtime

- Root workspace: Node.js 24+, pnpm workspace with npm/package-lock compatibility.
- Main user-facing app: static Clinical Drug Guide SPA served by `@workspace/api-server`.
- Main shell: `artifacts/api-server/clinical-drug-guide.html`.
- Main stylesheet: `artifacts/api-server/static/drug-guide.css`.
- Main client script: `artifacts/api-server/static/drug-guide.js`.
- Shared classic helper script: `artifacts/api-server/static/drug-guide-core.js`.
- Secondary user-facing route: `/api/converter-quickref`, rendered from `artifacts/api-server/src/routes/converter-quickref.ts`.
- Visual checks: Playwright design, layout-bug, smoke, accessibility, zoom, and all-drug layout suites.

## Current Visual Style

The current product direction is clinical minimal with restrained liquid-glass chrome. Clinical content surfaces are solid, readable, and high contrast. Glass and blur effects are reserved for app chrome, floating controls, search/dialog shells, and mobile navigation.

Preserve:

- Calm blue-grey page background.
- White or near-white clinical cards.
- Deep navy body text.
- Hairline borders.
- Soft shadows with low opacity.
- Compact but comfortable mobile spacing.
- Semantic colours for safety and drug-section accents.
- Mobile bottom dock as the primary section shortcut layer.

Avoid reintroducing:

- Dark filled active section chips.
- Heavy gradients on content rows.
- Large decorative glass surfaces under clinical text.
- Strong brown/orange active navigation fills.
- Patch-style duplicated final override layers without documenting them.

## Layout Principles

- The app is mobile-first, with `#main` as the internal scroll container.
- `html` and `body` are intentionally constrained; do not change the scroll model during CSS cleanup.
- The medication detail view uses a sticky app bar, sticky hero area, desktop/tablet horizontal section rail, decision workspace, content sections, related medicines, footer, scroll-to-top control, and mobile bottom dock.
- The decision workspace is the primary drug-page hierarchy: full clinical sections are the main column, while the decision panel contains "What matters now", inline quick prescribing, patient context summary, compact source status, stats, and compare action.
- Desktop at clinical workspace widths uses a two-column layout with a sticky right decision panel.
- Mobile hides the horizontal top section rail at `<=768px`; the bottom dock is the primary section shortcut layer.
- Clinical cards should remain dense enough for ward use, but not cramped.
- Horizontal rails are intentional for section chips, stats, related medicines, compare chips, and mode chips.
- Safe-area spacing and dynamic viewport units are part of the mobile behaviour.

High-risk layouts to preserve:

- `/#acamprosate`
- `/#naltrexone`
- `/api/converter-quickref`
- command palette/search
- favourites drawer
- patient panel
- inline quick prescribing and full quick prescribing panel
- user guide dialog
- compare view and compare bar
- mobile dock
- scroll-to-top
- related medicines
- clinical footer

## Colours

Canonical direction:

- Page background: cool blue-grey with subtle vertical depth.
- Content surfaces: white or near-white.
- Chrome surfaces: translucent white with blur where performance and contrast are acceptable.
- Primary text: deep navy.
- Muted text: blue-grey.
- Borders/dividers: cool grey-blue hairlines.
- Focus rings: visible, cool blue/violet, not colour-only.
- Risk and safety colours: preserve semantic meaning; use refinement around them rather than replacing them.

Current token source:

- The main SPA now keeps one top-level `:root` block in `artifacts/api-server/static/drug-guide.css`.
- New CSS should prefer base tokens such as `--ink`, `--surface`, `--muted`, `--rule`, and the current-state `--finish-*` tokens.
- Legacy alias families such as `--premium-*`, `--product-*`, `--ui-*`, and `--cc-*` remain only for compatibility while older selectors are retired.
- Converter quick reference tokens in `converter-quickref.ts` are isolated and should not be merged blindly.

`color-mix()` is an intentional modern-browser dependency for accent blending. Broad static fallbacks are deferred unless older hospital-managed browsers or WebViews become a supported target.

## Typography

Current direction:

- System font stack only; no remote font dependency.
- Body copy is clinical and readable, with compact line length where possible.
- Medication names use strong weight and clear hierarchy.
- Labels use restrained uppercase metadata styling where it improves scanability.
- Small clinical metadata remains secondary but must not fall below practical mobile readability.

Preserve:

- Strong medication title hierarchy.
- Compact app-bar wordmark.
- Clear section titles.
- Readable body line height inside clinical rows.
- Compact, pill-like metadata labels in the "What matters now" card.

Investigate:

- Repeated letter-spacing and uppercase label patterns across section labels, quick prescribing, palette chips, and related cards.
- Any label style that creates faint full-width ghost bands rather than compact metadata.

## Spacing

Current rhythm:

- Tight clinical density.
- Common spacing steps around 4, 8, 12, 16, and 20 px.
- Larger section gaps are used near related medicines and footer.
- Mobile bottom safe-area padding is part of the layout.

Preserve:

- Touch targets around 44 px where practical.
- Consistent app-bar icon grouping on mobile.
- Sufficient breathing room around hero, quick prescribing, "What matters now", section rows, related medicines, and footer.

Investigate:

- Duplicated mobile padding rules in late override blocks.
- Repeated app-bar and dock spacing rules.
- Related medicines/card rail padding and edge-fade rules.

## Radius And Shape

Current direction:

- Most product surfaces use moderate radius, typically about 10 to 16 px.
- Small controls use pill or rounded-rectangle treatment where appropriate.
- Cards should not become overly rounded or playful.

Preserve:

- App-bar and dock chrome rounding.
- Solid card radii for clinical content.
- Compact related medicine cards.
- Dialog sheet radii on mobile.

Investigate:

- Multiple competing radius variables across `--premium-*`, `--product-*`, and `--finish-*`.
- Older oversized or patch-specific radii that are no longer visible.

## Shadows And Elevation

Current direction:

- Soft, layered shadows for premium feel.
- Hairline borders do most of the structural work.
- Clinical content should look stable and readable, not floating heavily.
- Glass chrome may use stronger inset highlights and subtle elevation.

Preserve:

- Low-opacity card shadows.
- Slightly stronger elevation for palette, dialogs, floating buttons, dock, and app bar.

Investigate:

- Duplicate shadow tokens and repeated card shadow declarations.
- Older heavy shadow rules that are fully overridden by final product/finish layers.

## Buttons And Controls

Current direction:

- Buttons use compact, tactile shapes with visible focus states.
- Icon-only controls have accessible labels and 44 px mobile targets.
- App-bar mobile controls are grouped on the right.
- Section chips use light selected states with accent borders/text, not dark filled backgrounds.
- Destructive or safety-sensitive semantics remain visually distinct where present.

Preserve:

- Favourite, patient, and search app-bar controls.
- Copy controls and subdued copy icon treatment.
- Section rail active syncing.
- Mobile dock shortcuts: Summary, Safety, Dosing, Monitor, Search.

Investigate:

- Repeated `.copy-action`, `.cell-copy`, `.quick-prescribing-copy-card`, and `.cv-copy` rules.
- Repeated active chip rules that may still compete with final light selected states.
- Focus-visible consistency across app bar, palette, quick prescribing, related cards, and dock.

## Inputs And Forms

Current direction:

- Inputs are rounded, readable, and touch-safe.
- Search inputs should not trigger unwanted iOS zoom.
- Palette search should have a calm focus treatment without detached coloured halo artifacts.
- Patient context fields should remain clearly temporary and privacy-aware.

Preserve:

- Search input keyboard hints.
- Clear buttons and escape hints.
- 16 px mobile input font sizing.
- Strong visible focus states.

Investigate:

- Palette search wrapper and focus rules, which have several late corrective overrides.
- Favourites and patient panel input/header styling consistency.

## Cards And Surfaces

Current direction:

- Clinical cards are solid white/near-white with subtle borders.
- Semantic accent lines and labels are used to orient users, but content remains dominant.
- "What matters now" is a concise clinical snapshot at the top of the decision panel with compact task labels: Can prescribe?, Dose, Avoid, and Monitor.
- Related medicines are compact cards inside a polished related panel.

Preserve:

- First-viewport "What matters now" prominence.
- Inline quick-prescribing rows inside the decision panel.
- Patient-context chips and top row matches inside the decision panel.
- Compact source-status chip inside the decision panel.
- Section rows and copy controls.
- Related medicine horizontal rail on mobile.
- Solid clinical readability.

Investigate:

- Repeated `.clinical-brief`, `.clinical-brief-label`, `.siblings-panel`, `.sibling-card`, `.sec-cell`, `.sec-cell-label`, and quick prescribing row layers.
- Older section-row label-band rules that may conflict with compact labels.

## Navigation

Current direction:

- App bar: brand/wordmark plus favourites, patient, and search.
- Sticky hero: current drug context and primary action chips.
- Section rail: complete list of drug sections on desktop and tablet widths above the mobile breakpoint.
- Mobile dock: five high-frequency shortcuts only, and the primary mobile section shortcut layer.
- Compare bar: bottom fixed workflow control when compare is active.

Preserve:

- Existing section order.
- Existing section jump behaviour.
- Active-state syncing.
- Current mobile dock and compare bar choreography.

Investigate:

- App-bar compact rules and late "final app-bar" overrides.
- Sticky hero/nav background readability after scroll.
- Dock, scroll-to-top, and compare z-index/offset interactions.

## Modals And Dialogs

Current direction:

- Dialogs and panels use glass-like chrome with solid readable content.
- Focus trapping, `aria-modal`, `inert`, escape behaviour, and focus return are part of current behaviour.
- Mobile dialogs should stay contained, scroll internally, and avoid horizontal overflow.

Preserve:

- Command palette.
- Patient panel.
- Favourites drawer.
- Quick prescribing panel.
- User guide dialog.
- Compare view.

Investigate:

- Repeated overlay containment and `dvh` rules.
- Sticky modal headers.
- Palette/favourites/patient/quick-prescribing header spacing.
- Backdrop blur and mobile performance rules.

## Responsive Behaviour

Critical viewports for future checks:

- 320 px
- 375 px
- 390 px
- 414/430 px
- 600 px
- 768 px
- 834 px
- 1024 px
- 1280 px
- 1440 px

Fast-lane visual baselines:

- 390 px mobile
- 1280 px desktop

Also preserve:

- Landscape phone height behaviour.
- 200 percent zoom behaviour.
- iOS-style safe-area and keyboard containment assumptions.
- Hidden mobile scrollbar artifacts while keeping touch scrolling.

## Deprecated Or Non-Canonical Directions

Historical notes and old prompt outputs are not authoritative if they disagree with the current rendered UI.

Treat as stale or historical context:

- `docs/archive/extraction-report.md` preserves the historical extraction report and notes; it is not a current design reference.
- Old CSS comments labelled "final", "premium", "polish", or "override" are historical unless the current rendered UI confirms them.
- Generated `artifacts/api-server/dist/static/drug-guide.css` is build output, not the consolidation source.

Do not revive:

- Remote font loading.
- Dark/high-saturation active section chips.
- Heavy glass under clinical content.
- Large decorative effects that reduce readability.
- Broad redesign directions not reflected in current app.

## Styling Files

Canonical source files:

- `artifacts/api-server/static/drug-guide.css` - main global SPA stylesheet, currently high risk because it is large and contains many late override layers.
- `artifacts/api-server/clinical-drug-guide.html` - SPA shell, app-bar/dialog markup, CSS and JS cache keys.
- `artifacts/api-server/static/drug-guide.js` - dynamic UI rendering and inline style sources.
- `artifacts/api-server/static/drug-guide-core.js` - classic helper script loaded before the main SPA script.
- `artifacts/api-server/src/routes/converter-quickref.ts` - secondary route with isolated embedded CSS.
- `artifacts/api-server/static/converter-quickref.js` - converter quick reference client script.
- `scripts/src/design-audit.ts` - static design guard.
- `artifacts/api-server/tests/design.spec.ts` - focused design assertions.
- `artifacts/api-server/tests/layout-bugs-fast.spec.ts` and related Playwright specs - responsive/layout guards.

Generated or excluded from consolidation source:

- `artifacts/api-server/dist/**`
- `coverage/**`
- `artifacts/api-server/coverage/**`
- `playwright-report*/**`
- `test-results/**`
- `node_modules/**`
- `.local/**`

## High-Risk Files

- `artifacts/api-server/static/drug-guide.css`: large global cascade with many late final/premium/polish layers. Delete only exact duplicates or computed-style-proven no-ops.
- `artifacts/api-server/static/drug-guide.js`: many inline `style=` and `style.setProperty` paths for drug accents, compare geometry, dynamic display, and overlay state.
- `artifacts/api-server/src/routes/converter-quickref.ts`: embedded CSS is visually related but isolated; do not merge blindly with the SPA stylesheet.
- `artifacts/api-server/clinical-drug-guide.html`: cache keys and shell structure affect what browser checks actually load.

## Duplicated Or Conflicting Areas To Investigate

Mark these as `investigate` until a computed-style baseline confirms safe removal:

- App bar/mobile compact overrides.
- Premium/product/finish token families.
- Sticky hero and section nav chrome.
- Section chip active-state styling.
- Palette search, chips, results, and footer hints.
- User guide launcher and dialog.
- Related medicines panel and cards.
- Copy controls.
- Inline quick prescribing and popup rows.
- Clinical brief labels and item spacing.
- Modal containment and mobile `dvh` rules.
- Mobile dock rules.
- Compare-view responsive declarations.
- Inline JS style dependencies for accents, compare layout, palette state, and overlays.

## Required Future Baselines Before CSS Deletion

Before later consolidation/removal, capture visual or computed-style baselines for:

- app top at 390 and 1280
- sticky scrolled header, desktop section rail, and mobile dock
- decision panel and "What matters now"
- inline quick prescribing
- patient context summary and source status
- section rows with copy controls
- related medicines and footer
- command palette
- patient panel
- quick prescribing modal
- user guide
- compare view and compare bar
- converter quick reference

Do not commit generated screenshot artifacts unless explicitly requested.

## Available Checks For Future Passes

Static and identity:

- `git diff --check`
- `node --check artifacts/api-server/static/drug-guide.js`
- `npm run app:link -- -Slug acamprosate`
- `pnpm --filter @workspace/scripts run design:audit`

Focused browser checks:

- `pnpm --filter @workspace/api-server run test:layout-bugs-fast`
- `pnpm --filter @workspace/api-server run test:smoke-critical`
- `pnpm --filter @workspace/api-server run test:accessibility`
- `pnpm --filter @workspace/api-server exec playwright test --config playwright.design.config.ts --project 320 --project 390 --project 1280 --grep "drug detail layout|drug provenance status|quick prescribing opens|patient context|premium mobile dock" --reporter=list`

Broader gates:

- `npm run check:fast`
- `npm run check:quick`
- `npm run final:preflight`

Use the smallest relevant check for the change being made. Do not claim a browser or design check passed unless it was actually run.
