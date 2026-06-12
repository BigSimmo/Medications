import React from 'react';
import clsx from 'clsx';
import { useTheme } from '../theme/ThemeContext';
import { spacing, radii, fontSizes, lineHeights, shadows } from '../tokens';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {}

/**
 * Input renders a styled text input using the current theme colours and
 * spacing tokens. It forwards all standard input props to the native
 * `<input>` element.
 */
export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, style, ...rest }, ref) => {
    const { colors } = useTheme();
    return (
      <input
        ref={ref}
        className={clsx(className)}
        style={{
          background: colors.cardBg,
          color: colors.text,
          border: `1px solid ${colors.border}`,
          borderRadius: radii.sm,
          padding: `${spacing.sm} ${spacing.md}`,
          fontSize: fontSizes.md,
          lineHeight: lineHeights.md,
          boxShadow: shadows.sm,
          ...style,
        }}
        {...rest}
      />
    );
  }
);

Input.displayName = 'Input';
