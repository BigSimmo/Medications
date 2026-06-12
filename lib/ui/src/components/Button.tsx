import React from 'react';
import clsx from 'clsx';
import { spacing, radii, shadows, fontSizes, lineHeights } from '../tokens';
import { useTheme } from '../theme/ThemeContext';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /**
   * Visual style of the button.
   */
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';
  /**
   * Size of the button.
   */
  size?: 'sm' | 'md' | 'lg';
}

/**
 * Button renders an accessible HTML `<button>` with variants and sizes
 * derived from the design tokens. It consumes colours from the active theme.
 */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    { variant = 'primary', size = 'md', className, style, children, ...rest },
    ref
  ) => {
    const { colors } = useTheme();

    let background: string;
    let color: string;
    let border: string;

    switch (variant) {
      case 'secondary':
        background = colors.cardBg;
        color = colors.primary;
        border = `1px solid ${colors.primary}`;
        break;
      case 'ghost':
        background = 'transparent';
        color = colors.primary;
        border = 'none';
        break;
      case 'danger':
        background = colors.danger;
        color = '#fff';
        border = 'none';
        break;
      case 'success':
        background = colors.success;
        color = '#fff';
        border = 'none';
        break;
      default:
        background = colors.primary;
        color = '#fff';
        border = 'none';
    }

    let padding: string;
    let fontSize: string;

    switch (size) {
      case 'sm':
        padding = `${spacing.xs} ${spacing.sm}`;
        fontSize = fontSizes.sm;
        break;
      case 'lg':
        padding = `${spacing.md} ${spacing.lg}`;
        fontSize = fontSizes.lg;
        break;
      default:
        padding = `${spacing.sm} ${spacing.md}`;
        fontSize = fontSizes.md;
    }

    return (
      <button
        ref={ref}
        className={clsx(className)}
        style={{
          background,
          color,
          border,
          borderRadius: radii.md,
          padding,
          fontSize,
          lineHeight: lineHeights.md,
          cursor: 'pointer',
          boxShadow: shadows.sm,
          ...style,
        }}
        {...rest}
      >
        {children}
      </button>
    );
  }
);

Button.displayName = 'Button';
