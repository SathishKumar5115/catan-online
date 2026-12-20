import type { ReactNode } from 'react';

interface TileButtonProps {
  icon: ReactNode;
  label: string;
  badge?: number | string;
  active?: boolean;
  disabled?: boolean;
  size?: 'lg' | 'md' | 'sm';
  tone?: 'default' | 'green' | 'red' | 'amber';
  testId?: string;
  onClick?: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  className?: string;
}

const SIZE_MAP = {
  lg: 'h-16 w-16',
  md: 'h-14 w-14',
  sm: 'h-11 w-11',
} as const;

const TONE_MAP = {
  default: '',
  green: 'tile-btn-green',
  red: 'tile-btn-red',
  amber: 'tile-btn-amber',
} as const;

export function TileButton({
  icon,
  label,
  badge,
  active = false,
  disabled = false,
  size = 'lg',
  tone = 'default',
  testId,
  onClick,
  onMouseEnter,
  onMouseLeave,
  className = '',
}: TileButtonProps) {
  return (
    <button
      type="button"
      data-testid={testId}
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className={`tile-btn overflow-hidden ${SIZE_MAP[size]} ${TONE_MAP[tone]} ${
        active ? 'tile-btn-active' : ''
      } ${className}`}
    >
      <span className="flex items-center justify-center">{icon}</span>
      {badge !== undefined && (
        <span
          aria-hidden="true"
          className="font-display absolute right-0 top-0 flex min-h-[20px] min-w-[20px] items-center justify-center rounded-bl-[10px] bg-slate-800/75 px-1 text-[11px] font-extrabold leading-none text-white"
        >
          {badge}
        </span>
      )}
    </button>
  );
}
