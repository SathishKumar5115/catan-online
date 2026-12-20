import { AnimatePresence, motion } from 'motion/react';
import type { ToastNotice } from '../hooks/useGameRoom.js';
import { IconCross } from './Icons.js';

interface EventToastProps {
  toast: ToastNotice | null;
  onDismiss?: () => void;
}

export function EventToast({ toast, onDismiss }: EventToastProps) {
  const accent =
    toast?.kind === 'error'
      ? 'border-l-4 border-l-[#C62828]'
      : toast?.kind === 'warning'
        ? 'border-l-4 border-l-[#D97706]'
        : 'border-l-4 border-l-[#1561A8]';

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-3 z-50 flex justify-center px-3"
    >
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            data-testid="event-toast"
            initial={{ opacity: 0, y: -10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.97 }}
            transition={{ duration: 0.16 }}
            className={`parchment-panel pointer-events-auto flex max-w-md items-center gap-2.5 px-3.5 py-2 text-sm font-bold text-slate-900 shadow-2xl ${accent}`}
          >
            <span>{toast.text}</span>
            {onDismiss && (
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Dismiss notification"
                className="rounded p-1 text-slate-600 hover:bg-black/10"
              >
                <IconCross size={14} />
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
