import type { Resource } from '@catan/shared';
import { getResourceCardUrl, type ArtManifest } from '../lib/art.js';
import { RESOURCE_META } from '../lib/theme.js';

export function ResourceGlyphSvg({
  resource,
  size = 18,
}: {
  resource: Resource;
  size?: number;
}) {
  switch (resource) {
    case 'lumber':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <polygon points="12,3 5,13 9,13 4,19 20,19 15,13 19,13" fill="#FFFFFF" stroke="#14532D" strokeWidth="1.2" strokeLinejoin="round" />
          <rect x="10.5" y="18.5" width="3" height="3.5" fill="#FFFFFF" />
        </svg>
      );
    case 'brick':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="13" width="8.5" height="5" rx="1" fill="#FFFFFF" stroke="#7C2D12" strokeWidth="1.2" />
          <rect x="12.5" y="13" width="8.5" height="5" rx="1" fill="#FFFFFF" stroke="#7C2D12" strokeWidth="1.2" />
          <rect x="7.5" y="7" width="9" height="5" rx="1" fill="#FFFFFF" stroke="#7C2D12" strokeWidth="1.2" />
        </svg>
      );
    case 'wool':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="9" cy="11" r="4" fill="#FFFFFF" />
          <circle cx="14.5" cy="10.5" r="4.2" fill="#FFFFFF" />
          <circle cx="12" cy="14" r="4" fill="#FFFFFF" />
          <circle cx="7" cy="12" r="2.2" fill="#334155" />
          <rect x="8.5" y="16.5" width="2" height="3.5" rx="0.8" fill="#334155" />
          <rect x="13.5" y="16.5" width="2" height="3.5" rx="0.8" fill="#334155" />
        </svg>
      );
    case 'grain':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 4v16M12 7l-3.5-2.5M12 7l3.5-2.5M12 11l-4-2.5M12 11l4-2.5M12 15l-3.5-2M12 15l3.5-2" stroke="#713F12" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'ore':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <polygon points="4,18 9,8 14,13 17,9 21,18" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.3" strokeLinejoin="round" />
        </svg>
      );
  }
}

interface ResourceCardProps {
  resource: Resource | 'dev-generic' | 'card-back' | 'any';
  manifest: ArtManifest | null;
  count?: number;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  dimmed?: boolean;
  onClick?: () => void;
  disabled?: boolean;
  ariaLabel?: string;
  badgeText?: string;
  className?: string;
}

const SIZE_CLASSES: Record<'xs' | 'sm' | 'md' | 'lg', string> = {
  xs: 'h-7 w-5 rounded',
  sm: 'h-10 w-7 rounded-md',
  md: 'h-14 w-10 rounded-lg',
  lg: 'h-[70px] w-[50px] rounded-lg',
};

export function ResourceCard({
  resource,
  manifest,
  count,
  size = 'md',
  dimmed = false,
  onClick,
  disabled = false,
  ariaLabel,
  badgeText,
  className = '',
}: ResourceCardProps) {
  const artUrl =
    resource === 'any'
      ? null
      : getResourceCardUrl(manifest, resource, size === 'lg' ? '320' : '160');

  const label =
    resource === 'any'
      ? 'Any resource'
      : resource === 'dev-generic'
        ? 'Development card'
        : resource === 'card-back'
          ? 'Hidden card'
          : RESOURCE_META[resource].label;

  const fallbackBg =
    resource === 'any'
      ? '#475569'
      : resource === 'dev-generic'
        ? '#6D28D9'
        : resource === 'card-back'
          ? '#1E3A5F'
          : RESOURCE_META[resource].bg;

  const content = (
    <span
      className={`relative inline-flex select-none items-center justify-center overflow-visible border-2 border-slate-900/80 shadow-sm transition-transform ${
        SIZE_CLASSES[size]
      } ${dimmed ? 'opacity-40 grayscale-[45%]' : ''} ${
        onClick && !disabled ? 'cursor-pointer hover:-translate-y-0.5 active:translate-y-0' : ''
      } ${className}`}
      style={{ backgroundColor: artUrl ? 'transparent' : fallbackBg }}
    >
      {artUrl ? (
        <img
          src={artUrl}
          alt={label}
          className="h-full w-full rounded-[inherit] object-cover"
          draggable={false}
        />
      ) : resource === 'any' ? (
        <span className="font-extrabold text-white text-sm">?</span>
      ) : resource === 'dev-generic' ? (
        <span className="font-extrabold text-amber-200 text-xs">DEV</span>
      ) : resource === 'card-back' ? (
        <span className="h-3 w-3 rotate-45 rounded-[2px] border border-sky-200/80 bg-sky-300/30" />
      ) : (
        <ResourceGlyphSvg
          resource={resource}
          size={size === 'xs' ? 12 : size === 'sm' ? 15 : size === 'md' ? 22 : 26}
        />
      )}

      {count !== undefined && (
        <span
          className="absolute -right-1.5 -top-1.5 flex min-w-5 items-center justify-center rounded-full border border-white bg-slate-900 px-1 text-[11px] font-extrabold leading-4 text-white shadow"
          aria-hidden="true"
        >
          {count}
        </span>
      )}

      {badgeText && (
        <span
          className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-amber-400 px-1 text-[9px] font-extrabold leading-3.5 text-slate-950 shadow"
          aria-hidden="true"
        >
          {badgeText}
        </span>
      )}
    </span>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={ariaLabel ?? label}
        className="inline-flex bg-transparent p-0 border-0 disabled:cursor-not-allowed"
      >
        {content}
      </button>
    );
  }

  return (
    <span aria-label={ariaLabel ?? label} className="inline-flex">
      {content}
    </span>
  );
}
