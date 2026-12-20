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
          <polygon points="12,3 5,13 9,13 4,19 20,19 15,13 19,13" fill="#FFFFFF" />
          <rect x="10.5" y="18.5" width="3" height="3.5" fill="#FFFFFF" />
        </svg>
      );
    case 'brick':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="13" width="8.5" height="5" rx="1" fill="#FFFFFF" />
          <rect x="12.5" y="13" width="8.5" height="5" rx="1" fill="#FFFFFF" />
          <rect x="7.5" y="7" width="9" height="5" rx="1" fill="#FFFFFF" />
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
          <path d="M12 4v16M12 7l-3.5-2.5M12 7l3.5-2.5M12 11l-4-2.5M12 11l4-2.5M12 15l-3.5-2M12 15l3.5-2" stroke="#713F12" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );
    case 'ore':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <polygon points="4,18 9,8 14,13 17,9 21,18" fill="#FFFFFF" />
        </svg>
      );
  }
}

export type CardDisplaySize =
  | 'tiny'
  | 'xs'
  | 'sm'
  | 'offer'
  | 'composer'
  | 'phone'
  | 'hand'
  | 'lg';

interface ResourceCardProps {
  resource: Resource | 'dev-generic' | 'card-back' | 'any';
  manifest: ArtManifest | null;
  count?: number;
  size?: CardDisplaySize;
  dimmed?: boolean;
  alertBadge?: boolean;
  onClick?: () => void;
  disabled?: boolean;
  ariaLabel?: string;
  badgeText?: string;
  className?: string;
}

const SIZE_CLASSES: Record<CardDisplaySize, string> = {
  tiny: 'h-[22px] w-[16px] rounded-[3px]',
  xs: 'h-[28px] w-[20px] rounded-[4px]',
  sm: 'h-[42px] w-[30px] rounded-[5px]',
  offer: 'h-[50px] w-[36px] rounded-[5px]',
  composer: 'h-[56px] w-[40px] rounded-[6px]',
  phone: 'h-[62px] w-[44px] rounded-[6px]',
  hand: 'h-[68px] w-[48px] rounded-[6px]',
  lg: 'h-[78px] w-[56px] rounded-[7px]',
};

export function ResourceCard({
  resource,
  manifest,
  count,
  size = 'hand',
  dimmed = false,
  alertBadge = false,
  onClick,
  disabled = false,
  ariaLabel,
  badgeText,
  className = '',
}: ResourceCardProps) {
  const artUrl =
    resource === 'any'
      ? null
      : getResourceCardUrl(
          manifest,
          resource,
          size === 'lg' || size === 'hand' ? '320' : '160',
        );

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

  const showCornerBadge = count !== undefined && size !== 'tiny';

  const content = (
    <span
      className={`relative inline-flex select-none items-center justify-center overflow-hidden shadow-sm transition-transform ${
        SIZE_CLASSES[size]
      } ${artUrl ? '' : 'border border-slate-900/70'} ${
        dimmed ? 'opacity-40 grayscale-[40%]' : ''
      } ${
        onClick && !disabled
          ? 'cursor-pointer hover:-translate-y-0.5 active:translate-y-0'
          : ''
      } ${className}`}
      style={{ backgroundColor: artUrl ? 'transparent' : fallbackBg }}
    >
      {artUrl ? (
        <img
          src={artUrl}
          alt={label}
          className="h-full w-full object-contain"
          draggable={false}
        />
      ) : resource === 'any' ? (
        <span className="font-display text-sm font-extrabold text-white">?</span>
      ) : resource === 'dev-generic' ? (
        <span className="font-display text-[10px] font-extrabold text-amber-200">
          DEV
        </span>
      ) : resource === 'card-back' ? (
        <span className="h-2.5 w-2.5 rotate-45 rounded-[2px] border border-sky-200/80 bg-sky-300/30" />
      ) : (
        <ResourceGlyphSvg
          resource={resource}
          size={
            size === 'tiny'
              ? 10
              : size === 'xs'
                ? 13
                : size === 'sm'
                  ? 17
                  : size === 'phone'
                    ? 21
                    : 25
          }
        />
      )}

      {/* Colonist dark-blue quarter-rounded top-right count badge */}
      {showCornerBadge && (
        <span
          aria-hidden="true"
          className={`font-display absolute right-0 top-0 flex items-center justify-center rounded-bl-[8px] px-1 font-extrabold leading-none text-white shadow-sm ${
            size === 'xs'
              ? 'min-h-[14px] min-w-[14px] text-[9px]'
              : 'min-h-[18px] min-w-[18px] text-[11px]'
          } ${alertBadge ? 'bg-[#C62828]' : 'bg-[#1E3A8A]'}`}
        >
          {count}
        </span>
      )}

      {badgeText && (
        <span
          className="font-display absolute bottom-0 inset-x-0 bg-slate-900/85 text-center text-[9px] font-extrabold leading-3.5 text-amber-300"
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
        className="inline-flex border-0 bg-transparent p-0 disabled:cursor-not-allowed"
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
