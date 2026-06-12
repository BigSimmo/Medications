# UI Design System

This package provides a centralised set of design tokens and primitive
UI components for the Clinical Drug Guide. The goal is to offer a
consistent foundation across all applications within this monorepo and to
replace ad‑hoc CSS with a structured design system.

## Installation

Because this package lives in the monorepo, no additional install step
is required. The UI package depends on `react` as a peer and uses
`clsx` for conditional class names.

## Tokens

Tokens are defined in `src/tokens.ts` and include:

- **Colours:** Three palettes (`lightTheme`, `darkTheme`, `highContrastTheme`) with
  keys like `primary`, `secondary`, `success`, `warning`, `danger`, `text`,
  `mutedText`, `border` and `focus`.
- **Spacing:** Scale from `xs` through `3xl` expressed in pixels.
- **Radii:** Corner radii from `none` to `pill`.
- **Shadows:** Elevation styles `sm`, `md`, `lg`.
- **Typography:** Font sizes and line heights (`fontSizes` and `lineHeights`), plus font stacks (`fonts`).
- **Z‑Index:** Layers for overlays, modals and toasts.
- **Breakpoints:** Responsive thresholds `sm` through `2xl`.

You can import individual token groups or the aggregated `tokens`:

```ts
import { tokens, lightTheme, darkTheme, highContrastTheme } from '@workspace/ui';

console.log(tokens.spacing.md); // '12px'
```

## Theme Provider

Use the `ThemeProvider` component to supply a palette to all child
components. If omitted, the light theme is used by default.

```tsx
import { ThemeProvider, darkTheme, Card } from '@workspace/ui';

export function MyApp() {
  return (
    <ThemeProvider theme={darkTheme}>
      <Card>
        Dark themed content
      </Card>
    </ThemeProvider>
  );
}
```

The `useTheme` hook exposes the current theme within custom components.

## Components

The following primitives are available:

| Component | Description |
|-----------|-------------|
| `Box` | Low‑level wrapper that renders any element and forwards props. |
| `Stack` | Flex container that arranges children in a row or column with spacing. |
| `Button` | Button element with variants (`primary`, `secondary`, `ghost`, `danger`, `success`) and sizes (`sm`, `md`, `lg`). |
| `Input` | Styled text input respecting the current theme. |
| `Card` | Container with border, padding and shadow. |
| `Modal` | Centred dialog with backdrop and escape‑to‑close behaviour. |
| `Drawer` | Side panel that slides from the left or right. |
| `Toast` | Temporary message that appears at the bottom of the viewport. |

These components are deliberately unopinionated about layout and state.
Compose them to build more complex interfaces. For example:

```tsx
import { Card, Stack, Button, Input } from '@workspace/ui';

function LoginCard() {
  return (
    <Card>
      <Stack gap="md">
        <Input placeholder="Username" />
        <Input placeholder="Password" type="password" />
        <Button variant="primary">Log in</Button>
      </Stack>
    </Card>
  );
}
```

## High contrast mode

The `highContrastTheme` palette provides maximum contrast for users with
low vision. Use it when a user prefers high contrast or when
colour‑blind accessibility is required.

## Contributing

All components should consume tokens via the `useTheme` hook and avoid
hard‑coding colours or spacing. When adding new primitives, extend the
existing token scales rather than introducing bespoke values.
