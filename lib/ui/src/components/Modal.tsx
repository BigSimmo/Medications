import React, { useEffect } from 'react';
import { useTheme } from '../theme/ThemeContext';
import { zIndices, radii, spacing, shadows } from '../tokens';
import clsx from 'clsx';

export interface ModalProps extends React.HTMLAttributes<HTMLDivElement> {
  /**
   * Whether the modal is open. When false, nothing is rendered.
   */
  open: boolean;
  /**
   * Called when the user requests to close the modal, via clicking the
   * backdrop or pressing the Escape key.
   */
  onClose: () => void;
  /**
   * ID of the element containing the modal title, for accessible labelling.
   */
  titleId?: string;
}

/**
 * Modal renders a centred dialog with a semi-transparent backdrop. It
 * listens for the Escape key to close itself and reports click events on
 * the backdrop to the onClose callback.
 */
export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  children,
  className,
  style,
  titleId,
  ...rest
}) => {
  const { colors } = useTheme();

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleOverlayClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className={clsx(className)}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
        backgroundColor: 'rgba(0, 0, 0, 0.4)',
        zIndex: zIndices.modal,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        ...style,
      }}
      onClick={handleOverlayClick}
      {...rest}
    >
      <div
        style={{
          background: colors.cardBg,
          color: colors.text,
          borderRadius: radii.md,
          boxShadow: shadows.lg,
          padding: spacing.lg,
          minWidth: '280px',
          maxWidth: '90%',
        }}
      >
        {children}
      </div>
    </div>
  );
};
