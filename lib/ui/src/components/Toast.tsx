import React, { useEffect } from 'react';
import { useTheme } from '../theme/ThemeContext';
import { zIndices, spacing, radii, shadows } from '../tokens';

export interface ToastProps {
  /**
   * Whether the toast is visible.
   */
  open: boolean;
  /**
   * Message text to display inside the toast.
   */
  message: string;
  /**
   * Severity of the message. Controls the background colour.
   */
  severity?: 'info' | 'success' | 'warning' | 'error';
  /**
   * Duration in milliseconds before the toast automatically closes.
   */
  duration?: number;
  /**
   * Called when the toast should be closed.
   */
  onClose: () => void;
}

/**
 * Toast displays a transient message over the main content. It appears
 * near the bottom of the viewport and dismisses itself after a timeout.
 */
export const Toast: React.FC<ToastProps> = ({
  open,
  message,
  severity = 'info',
  duration = 3000,
  onClose,
}) => {
  const { colors } = useTheme();

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      onClose();
    }, duration);
    return () => clearTimeout(timer);
  }, [open, duration, onClose]);

  if (!open) return null;

  let backgroundColor: string;
  switch (severity) {
    case 'success':
      backgroundColor = colors.success;
      break;
    case 'warning':
      backgroundColor = colors.warning;
      break;
    case 'error':
      backgroundColor = colors.danger;
      break;
    default:
      backgroundColor = colors.primary;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        bottom: spacing.lg,
        left: '50%',
        transform: 'translateX(-50%)',
        background: backgroundColor,
        color: '#fff',
        padding: `${spacing.sm} ${spacing.md}`,
        borderRadius: radii.md,
        boxShadow: shadows.md,
        zIndex: zIndices.toast,
        minWidth: '200px',
        textAlign: 'center',
      }}
    >
      {message}
    </div>
  );
};
