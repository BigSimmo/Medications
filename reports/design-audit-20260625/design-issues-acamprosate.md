# Medications Design Bug List - Acamprosate

Audit date: 2026-06-25
Surface: `http://127.0.0.1:8081/#acamprosate`
Evidence: current in-app browser screenshots in this folder.

## Screenshots Captured

- `01-desktop-acamprosate-full.png` - desktop/narrow browser top state.
- `02-desktop-acamprosate-scrolled.png` - scrolled medication section list.
- `03-mobile-acamprosate-full.png` - mobile viewport with retained internal scroll.
- `04-mobile-acamprosate-top-full.png` - mobile capture before resetting `#main` scroll.
- `05-mobile-acamprosate-viewport-after-top-scroll.png` - true mobile first viewport after `#main` scroll reset.
- `06-search-panel.png` - search dialog/palette state.

## Priority Issues To Fix

1. Mobile resize/hash state can preserve the wrong internal scroll position.
   Evidence: `#main` remained at `scrollTop: 722` after mobile capture/reload at `/#acamprosate`, so the first visible mobile state started mid-content rather than at the drug header. This can make the page appear to open at a random clinical row.
   Fix direction: normalize `#main` scroll restoration on hash drug navigation, viewport breakpoint changes, and app-link entry.

2. Mobile shortcut/navigation content is exposed before main clinical content in the DOM/accessibility tree.
   Evidence: the DOM snapshot places `navigation "Medication shortcuts"` with page-order buttons and workflow buttons before the clinical decision summary, even when this shortcut UI is not visibly presented as the primary screen content.
   Fix direction: ensure collapsed/hidden shortcut menu content is inert or aria-hidden until opened, and expose only the visible trigger in the normal reading order.

3. Mobile shortcut controls have undersized effective widths.
   Evidence: automated measurements found many `.mobile-dock-item.mobile-fab-section` and `.mobile-fab-action` buttons with width around `30px` while height is `56px`.
   Fix direction: give the visible interactive target at least a 44x44 px effective hit area, and verify the actual clickable box, not only its parent.

4. Search dialog overflows/clips horizontally in the current browser width.
   Evidence: `06-search-panel.png` shows category/task chips extending beyond the right edge of the dialog; "Dermatology" and later categories are partially cut off.
   Fix direction: add clearer horizontal scroll affordance, edge padding, and/or wrap behavior; avoid clipping visible chip text at the modal edge.

5. Search filter chips are too small for clinical scanning.
   Evidence: category chips compute around `8.96px` font size, and task-count chips around `9.28px` for counts.
   Fix direction: raise chip label/count sizes and reduce uppercase/letter-spacing compression, especially inside modal controls.

6. Search result metadata is too small and visually noisy.
   Evidence: result cards show "High confidence" and dates in very small badges; the density makes secondary metadata compete with the medicine name without being comfortably readable.
   Fix direction: simplify the metadata row, increase size/contrast, and keep date/source confidence scannable without microtype.

7. The search dialog footer uses cryptic keyboard text.
   Evidence: `06-search-panel.png` footer shows `f1 - Enter - Esc` styling that is hard to parse and very small.
   Fix direction: use explicit labels such as `Enter to open` and `Esc to close`, or hide keyboard hints on touch/mobile widths.

8. Mobile first viewport spends too much vertical space before actionable clinical content.
   Evidence: `05-mobile-acamprosate-viewport-after-top-scroll.png` shows app bar, hero, tags, stats, quick prescribing, and only the top of Rapid Summary by the bottom of the viewport.
   Fix direction: tighten hero/stat/quick-prescribing spacing on mobile or make the primary "Rapid Summary" row visible earlier.

9. Quick prescribing tabs look like active controls but do not communicate their state clearly.
   Evidence: "Class & Role", "Route / Formulation", and "Usual Dose & Max" read as three equal pills with no obvious selected tab, disclosure behavior, or destination.
   Fix direction: clarify whether these are tabs, anchors, or static summaries; add selected/pressed state and stronger labels if interactive.

10. Repeated "Safety" labels in mobile shortcut order are ambiguous.
    Evidence: DOM snapshot shows page-order buttons `02 Safety` and `06 Safety`, likely corresponding to different sections such as risk and contraindications.
    Fix direction: use distinct user-facing shortcut labels, e.g. `Risk` and `Contraindications`, while keeping full section titles available.

11. Section cards rely heavily on low-contrast pastel icon pills and small arrows.
    Evidence: scrolled state shows section rows with subtle icons and right chevrons; the row title is strong, but the row affordance is otherwise understated.
    Fix direction: keep the clinical calm style but make row affordance/focus/pressed states more explicit.

12. Copy buttons are visually faint and may be missed.
    Evidence: section row copy controls appear as very low-contrast outline icons at the far right of content rows.
    Fix direction: increase contrast or reveal a clearer hover/focus state; ensure accessible labels remain specific.

13. Some clinical labels use very small uppercase metadata styling.
    Evidence: labels such as `ADDICTION MEDICINE`, `MAX DOSE`, `BOTTOM LINE`, and modal category chips use compressed uppercase text.
    Fix direction: audit all uppercase metadata labels for minimum readable size and contrast, especially on mobile and zoom.

14. Favourites count badge is too small.
    Evidence: `.favourites-count` computed at `8.8px`.
    Fix direction: enlarge the numeric badge or simplify the badge treatment so it remains legible at a glance.

15. Scroll-to-top button misses the 44x44 px target size.
    Evidence: `.scroll-top-btn` measured `42x42`.
    Fix direction: increase the target box to at least 44x44 while preserving the visual size if needed.

## Evidence Limits

- This audit covered the visible Acamprosate page, current app-bar search dialog, and mobile/desktop responsive states.
- It did not fully test keyboard navigation, screen reader announcements, zoom at 200%, all medication pages, patient panel, favourites drawer, compare view, or quick prescribing modal internals.
- Screenshots alone cannot prove WCAG compliance; the issues above are visible or DOM-measured risks to verify in implementation.
