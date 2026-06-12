import React from 'react';
import { useTheme } from '../theme/ThemeContext';
import { zIndices, spacing, shadows } from '../tokens';
import clsx from 'clsx';

export interface DrawerProps extends React.HTMLAttributes<HTMLDivElement> {
  /**
   * Whether the drawer is open. When false, nothing is rendered.
   */
  open: boolean;
  /**
   * Called when the user requests to close the drawer by clicking the
   * backdrop.
   */
  onClose: () => void;
  /**
   * Position of the drawer. Defaults to 'right'.
   */
  position?: 'left' | 'right';
}

/**
 * Drawer renders a side panel that slides in from the left or right with a
 * semi-transparent backdrop. It does not handle keyboard focus trapping.
 */
export const Drawer: React.FC<DrawerProps> = ({
  open,
  onClose,
  position = 'right',
  className,
  style,
  children,
  ...rest
}) => {
  const { colors } = useTheme();
  if (!open) return null;

  const handleOverlayClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  return (
    <div
      className={clsx(className)}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
        backgroundColor: 'rgba(0, 0, 0, 0.4)',
        zIndex: zIndices.overlay,
        ...style,
      }}
      onClick={handleOverlayClick}
      {...rest}
    >
      <div
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          [position]: 0,
          width: '300px',
          maxWidth: '80%',
          background: colors.cardBg,
          color: colors.text,
          padding: spacing.lg,
          boxShadow: shadows.lg,
          overflowY: 'auto',
        }}
      >
        {children}
      </div>
    </div>
  );
};
