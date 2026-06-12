import React from 'react';
import clsx from 'clsx';
import { spacing } from '../tokens';

export interface StackProps extends React.HTMLAttributes<HTMLDivElement> {
  /**
   * Direction of stacking. Defaults to vertical (`column`).
   */
  direction?: 'row' | 'column';
  /**
   * Gap between children. Accepts keys from the spacing tokens.
   */
  gap?: keyof typeof spacing;
  /**
   * Align items along the cross axis.
   */
  align?: React.CSSProperties['alignItems'];
  /**
   * Justify items along the main axis.
   */
  justify?: React.CSSProperties['justifyContent'];
}

/**
 * Stack arranges children in a horizontal or vertical flex layout with
 * consistent spacing. Use it for vertical or horizontal lists of items.
 */
export const Stack = React.forwardRef<HTMLDivElement, StackProps>(
  (
    {
      direction = 'column',
      gap = 'md',
      align,
      justify,
      className,
      style,
      children,
      ...rest
    },
    ref
  ) => {
    return (
      <div
        ref={ref}
        className={clsx(className)}
        style={{
          display: 'flex',
          flexDirection: direction,
          alignItems: align,
          justifyContent: justify,
          gap: spacing[gap],
          ...style,
        }}
        {...rest}
      >
        {children}
      </div>
    );
  }
);

Stack.displayName = 'Stack';
