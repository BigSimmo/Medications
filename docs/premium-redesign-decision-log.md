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
