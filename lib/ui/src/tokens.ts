/*
 * Centralised design tokens for colours, spacing, radii, shadows,
 * typography, z-index values and breakpoints. These values were
 * selected based on the existing clinical drug guide design guidelines
 * and provide a consistent foundation for building UI components.
 */

export const spacing = {
  xs: '4px',
  sm: '8px',
  md: '12px',
  lg: '16px',
  xl: '24px',
  '2xl': '32px',
  '3xl': '48px',
} as const;

export const radii = {
  none: '0px',
  sm: '4px',
  md: '8px',
  lg: '12px',
  pill: '9999px',
} as const;

export const shadows = {
  sm: '0 1px 2px rgba(0, 0, 0, 0.05)',
  md: '0 2px 4px rgba(0, 0, 0, 0.1)',
  lg: '0 4px 8px rgba(0, 0, 0, 0.12)',
} as const;

export const fontSizes = {
  xs: '12px',
  sm: '14px',
  md: '16px',
  lg: '20px',
  xl: '24px',
  '2xl': '30px',
} as const;

export const lineHeights = {
  xs: '16px',
  sm: '20px',
  md: '24px',
  lg: '28px',
  xl: '32px',
  '2xl': '36px',
} as const;

export const fonts = {
  sans: '"Inter", system-ui, sans-serif',
  serif: '"Merriweather", serif',
  mono: '"SFMono-Regular", Menlo, monospace',
} as const;

export const zIndices = {
  base: 0,
  dropdown: 1000,
  overlay: 1300,
  modal: 1400,
  toast: 1500,
} as const;

export const breakpoints = {
  sm: '480px',
  md: '768px',
  lg: '1024px',
  xl: '1280px',
  '2xl': '1536px',
} as const;

export interface Theme {
  colors: {
    pageBg: string;
    cardBg: string;
    primary: string;
    secondary: string;
    success: string;
    warning: string;
    danger: string;
    text: string;
    mutedText: string;
    border: string;
    focus: string;
  };
}

// Light colour palette based off the existing drug guide design
export const lightTheme: Theme = {
  colors: {
    pageBg: '#F7F8FA',
    cardBg: '#FFFFFF',
    primary: '#0B407A',
    secondary: '#0055A4',
    success: '#007B5F',
    warning: '#F1C21B',
    danger: '#D0262E',
    text: '#0B0F19',
    mutedText: '#6A6F7A',
    border: '#E1E6EC',
    focus: '#2558B8',
  },
};

// Dark colour palette suitable for low-light environments
export const darkTheme: Theme = {
  colors: {
    pageBg: '#0B0F19',
    cardBg: '#1D2331',
    primary: '#4C9AFF',
    secondary: '#6BA5FF',
    success: '#2CD58D',
    warning: '#F4D33F',
    danger: '#F36B7F',
    text: '#FFFFFF',
    mutedText: '#A5AFC4',
    border: '#2B3446',
    focus: '#6BA5FF',
  },
};

// High contrast palette to meet WCAG AAA for users with low vision
export const highContrastTheme: Theme = {
  colors: {
    pageBg: '#000000',
    cardBg: '#000000',
    primary: '#FFFFFF',
    secondary: '#FFFF00',
    success: '#00FF00',
    warning: '#FFFF00',
    danger: '#FF0000',
    text: '#FFFFFF',
    mutedText: '#AAAAAA',
    border: '#FFFFFF',
    focus: '#FFFFFF',
  },
};

export const tokens = {
  spacing,
  radii,
  shadows,
  fontSizes,
  lineHeights,
  fonts,
  zIndices,
  breakpoints,
};
