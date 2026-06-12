import React from 'react';
import clsx from 'clsx';
import { useTheme } from '../theme/ThemeContext';
import { radii, shadows, spacing } from '../tokens';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {}

/**
 * Card provides a container with a background, border, shadow and padding.
 */
export const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, style, children, ...rest }, ref) => {
    const { colors } = useTheme();
    return (
      <div
        ref={ref}
        className={clsx(className)}
        style={{
          background: colors.cardBg,
          border: `1px solid ${colors.border}`,
          borderRadius: radii.md,
          boxShadow: shadows.sm,
          padding: spacing.lg,
          ...style,
        }}
        {...rest}
      >
        {children}
      </div>
    );
  }
);

Card.displayName = 'Card';
