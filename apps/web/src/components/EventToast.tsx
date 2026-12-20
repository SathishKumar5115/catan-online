import { AnimatePresence, motion } from 'motion/react';
import type { ToastNotice } from '../hooks/useGameRoom.js';

interface EventToastProps {
  toast: ToastNotice | null;
  onDismiss?: () => void;
}

export function EventToast({ toast, onDismiss }: EventToastProps) {
  const tone =
    toast?.kind === 'error'
      ? 'border-red-600 bg-red-50 text-red-900'
      : toast?.kind === 'warning'
        ? 'border-amber-500 bg-amber-50 text-amber-950'
        : 'border-sky-600 bg-sky-50 text-sky-950';

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-14 z-50 flex justify-center px-3"
    >
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            data-testid="event-toast"
            initial={{ opacity: 0, y: -10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            className={`pointer-events-auto flex max-w-md items-center gap-2 rounded-xl border-2 px-3.5 py-2 text-sm font-semibold shadow-lg ${tone}`}
          >
            <span>{toast.text}</span>
            {onDismiss && (
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Dismiss notification"
                className="ml-1 rounded px-1.5 py-0.5 text-xs font-bold opacity-70 hover:opacity-100"
              >
                ×
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
