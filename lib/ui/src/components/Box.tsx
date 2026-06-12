import React from 'react';
import clsx from 'clsx';

export interface BoxProps extends React.HTMLAttributes<HTMLElement> {
  /**
   * The element type to render. Defaults to `div`.
   */
  as?: React.ElementType;
}

/**
 * Box is a low-level layout component that renders any HTML element and
 * forwards common props. Use it as a building block for more complex
 * components.
 */
export const Box = React.forwardRef<HTMLElement, BoxProps>(
  ({ as: Component = 'div', className, style, ...rest }, ref) => {
    return (
      <Component ref={ref as any} className={clsx(className)} style={style} {...rest} />
    );
  }
);

Box.displayName = 'Box';
