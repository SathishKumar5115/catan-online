interface IconProps {
  size?: number;
  className?: string;
}

export function IconSettings({ size = 22, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M10.2 2.4h3.6l.7 2.5a7.7 7.7 0 0 1 1.7.7l2.2-1.3 2.5 2.5-1.3 2.2c.3.5.5 1.1.7 1.7l2.5.7v3.6l-2.5.7a7.7 7.7 0 0 1-.7 1.7l1.3 2.2-2.5 2.5-2.2-1.3c-.5.3-1.1.5-1.7.7l-.7 2.5h-3.6l-.7-2.5a7.7 7.7 0 0 1-1.7-.7l-2.2 1.3-2.5-2.5 1.3-2.2a7.7 7.7 0 0 1-.7-1.7l-2.5-.7v-3.6l2.5-.7c.2-.6.4-1.2.7-1.7L3.3 6.8l2.5-2.5 2.2 1.3c.5-.3 1.1-.5 1.7-.7l.5-2.5ZM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"
      />
    </svg>
  );
}

export function IconRules({ size = 22, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        d="M3 5.5C3 4.4 4 3.5 5.2 3.5h4.3c1 0 1.9.4 2.5 1.1.6-.7 1.5-1.1 2.5-1.1h4.3c1.2 0 2.2.9 2.2 2v12.8c0 1-.8 1.8-1.8 1.8h-4.7c-1 0-1.9.4-2.5 1.1-.6-.7-1.5-1.1-2.5-1.1H4.8c-1 0-1.8-.8-1.8-1.8V5.5Zm8 1.6v10.6c-.5-.3-1.1-.4-1.7-.4H5.4V6.2h4c.7 0 1.2.3 1.6.9Zm2 0c.4-.6.9-.9 1.6-.9h4v11.1h-3.9c-.6 0-1.2.1-1.7.4V7.1Z"
      />
    </svg>
  );
}

export function IconFullscreen({ size = 22, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        d="M3 3h7v3H6v4H3V3Zm11 0h7v7h-3V6h-4V3ZM3 14h3v4h4v3H3v-7Zm15 4v-4h3v7h-7v-3h4Z"
      />
    </svg>
  );
}

export function IconInfo({ size = 22, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1.4 4.8a1.4 1.4 0 1 1 2.8 0 1.4 1.4 0 0 1-2.8 0ZM10.4 10h3.2v7.6h-3.2V10Z"
      />
    </svg>
  );
}

export function IconBank({ size = 22, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 2.5 2.5 7.5V10h19V7.5L12 2.5ZM4.5 11.5h3v6h-3v-6Zm6 0h3v6h-3v-6Zm6 0h3v6h-3v-6ZM2.5 19h19v2.5h-19V19Z"
      />
    </svg>
  );
}

export function IconTrade({ size = 26, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        d="M15.5 3.5 21 8.5l-5.5 5V10H4V7h11.5V3.5ZM8.5 10.5 3 15.5l5.5 5V17H20v-3H8.5v-3.5Z"
      />
    </svg>
  );
}

export function IconDevCard({ size = 26, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect x="4" y="2.5" width="16" height="19" rx="2.5" fill="currentColor" />
      <polygon
        points="12,6.5 13.7,10.2 17.7,10.6 14.6,13.3 15.5,17.2 12,15.1 8.5,17.2 9.4,13.3 6.3,10.6 10.3,10.2"
        fill="#F6F1E4"
      />
    </svg>
  );
}

export function IconRoad({ size = 26, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <polygon points="3.5,17.5 17.5,3.5 21,7 7,21" fill="currentColor" />
      <polygon points="5.2,17.8 17.8,5.2 19,6.4 6.4,19" fill="#FFFFFF" fillOpacity="0.32" />
    </svg>
  );
}

export function IconSettlement({ size = 26, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <polygon points="10.5,4 3,10.5 3,20.5 18,20.5 18,10.5" fill="currentColor" />
      <polygon points="18,10.5 21.5,8 21.5,18 18,20.5" fill="currentColor" fillOpacity="0.65" />
      <path d="M8.5 20.5v-5a2 2 0 1 1 4 0v5h-4Z" fill="#F6F1E4" />
    </svg>
  );
}

export function IconCity({ size = 26, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <polygon points="2.5,20.5 2.5,7.5 6.5,3.5 10.5,7.5 10.5,11 15,7.5 19.5,11 19.5,20.5" fill="currentColor" />
      <polygon points="19.5,11 22,9.2 22,18.7 19.5,20.5" fill="currentColor" fillOpacity="0.65" />
      <rect x="5" y="9" width="3" height="3" rx="0.5" fill="#F6F1E4" />
      <rect x="5" y="14" width="3" height="3" rx="0.5" fill="#F6F1E4" />
      <path d="M13.5 20.5v-4.2a1.7 1.7 0 1 1 3.4 0v4.2h-3.4Z" fill="#F6F1E4" />
    </svg>
  );
}

export function IconDice({ size = 26, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="3.5" fill="currentColor" />
      <circle cx="8" cy="8" r="1.8" fill="#F6F1E4" />
      <circle cx="16" cy="8" r="1.8" fill="#F6F1E4" />
      <circle cx="12" cy="12" r="1.8" fill="#F6F1E4" />
      <circle cx="8" cy="16" r="1.8" fill="#F6F1E4" />
      <circle cx="16" cy="16" r="1.8" fill="#F6F1E4" />
    </svg>
  );
}

export function IconEndTurn({ size = 26, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <polygon points="4,5 12.5,12 4,19" fill="currentColor" />
      <polygon points="12.5,5 21,12 12.5,19" fill="currentColor" />
    </svg>
  );
}

export function IconKnight({ size = 18, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      {/* Solid knight helmet + diagonal sword */}
      <path
        fill="currentColor"
        d="M9.5 3.5c3.2 0 5.6 2.1 6.1 5.4l.7 4.9-2.2 1.5V20H4.9v-4.7L2.7 13.8l.7-4.9C3.9 5.6 6.3 3.5 9.5 3.5ZM5.6 10.2v2.4h7.8v-2.4H5.6Zm3 2.4v4.4h1.8v-4.4H8.6Z"
      />
      <polygon
        fill="currentColor"
        points="21.5,3 17.6,4.2 16.8,7.4 14.9,9.3 16.5,10.9 18.4,9 21.3,7.8"
      />
      <rect x="14.5" y="10.8" width="2.4" height="6.2" rx="0.8" transform="rotate(-45 15.7 13.9)" fill="currentColor" />
    </svg>
  );
}

export function IconLongestRoad({ size = 18, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      {/* Two solid joined road bars */}
      <polygon
        fill="currentColor"
        points="2.5,14.5 11.5,5.5 14.5,8.5 5.5,17.5"
      />
      <polygon
        fill="currentColor"
        points="10,9.5 19,18.5 21.8,15.7 12.8,6.7"
      />
    </svg>
  );
}

export function IconChat({ size = 20, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        d="M3 5.5C3 4.1 4.1 3 5.5 3h13C19.9 3 21 4.1 21 5.5v9c0 1.4-1.1 2.5-2.5 2.5H9.2L4.2 21.2c-.6.5-1.2.1-1.2-.6V5.5Z"
      />
    </svg>
  );
}

export function IconLog({ size = 20, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        d="M4 4h16a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 4 4Zm2.5 3.5V10h11V7.5h-11Zm0 4.5v2.5h11V12h-11Zm0 4.5V19h7v-2.5h-7Z"
      />
    </svg>
  );
}

export function IconCheck({ size = 20, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <polygon
        fill="currentColor"
        points="9.2,19.4 3,13.2 5.8,10.4 9.2,13.8 18.2,4.8 21,7.6"
      />
    </svg>
  );
}

export function IconCross({ size = 20, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <polygon
        fill="currentColor"
        points="19.8,7 17,4.2 12,9.2 7,4.2 4.2,7 9.2,12 4.2,17 7,19.8 12,14.8 17,19.8 19.8,17 14.8,12"
      />
    </svg>
  );
}

export function IconPencil({ size = 20, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        d="M16.9 3.3 20.7 7.1 8.8 19H5v-3.8L16.9 3.3ZM3.5 20.5h17V22h-17v-1.5Z"
      />
    </svg>
  );
}

export function IconFlag({ size = 20, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        d="M5 3h2.8v18H5V3Zm3.5 1.5h11L17 9l2.5 4.5h-11v-9Z"
      />
    </svg>
  );
}

export function IconCrown({ size = 18, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <polygon
        fill="currentColor"
        points="3,19 2,7 7.5,11.5 12,5 16.5,11.5 22,7 21,19"
      />
    </svg>
  );
}

export function IconUser({ size = 24, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="8.2" r="4.2" fill="currentColor" />
      <path
        fill="currentColor"
        d="M4.5 20.5c0-4.1 3.4-6.8 7.5-6.8s7.5 2.7 7.5 6.8H4.5Z"
      />
    </svg>
  );
}

export function IconTrophy({ size = 22, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        d="M6 3h12v3h3v3.5c0 2.4-1.7 4.3-4 4.7A5.8 5.8 0 0 1 13.5 16v2.5H17V21H7v-2.5h3.5V16A5.8 5.8 0 0 1 7 14.2c-2.3-.4-4-2.3-4-4.7V6h3V3Zm-1 5v1.5c0 1.2.8 2.1 1.9 2.4L6.3 8H5Zm14 0h-1.3l-.6 3.9c1.1-.3 1.9-1.2 1.9-2.4V8Z"
      />
    </svg>
  );
}

export function IconPause({ size = 18, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect x="5" y="4" width="5" height="16" rx="1" fill="currentColor" />
      <rect x="14" y="4" width="5" height="16" rx="1" fill="currentColor" />
    </svg>
  );
}

export function IconBot({ size = 18, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        d="M10.8 2h2.4v3H18a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3h4.8V2ZM8.5 10.5a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6Zm7 0a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6ZM8 16.2v1.8h8v-1.8H8Z"
      />
    </svg>
  );
}

export function IconWifiOff({ size = 18, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        d="M3.5 5.6 5.6 3.5l14.9 14.9-2.1 2.1-3.3-3.3a5.8 5.8 0 0 0-6.2 0l-2-2.2a8.8 8.8 0 0 1 5.7-1.7L9.3 10a11.7 11.7 0 0 0-5.1 2.4L2 10.1a14.8 14.8 0 0 1 5.1-2.8L3.5 5.6ZM12 18.2a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4Zm0-13c3.9 0 7.5 1.5 10.2 4l-2.2 2.3A11.8 11.8 0 0 0 12 8.2c-.5 0-1 0-1.5.1L8.1 5.9c1.2-.5 2.5-.7 3.9-.7Z"
      />
    </svg>
  );
}

export function IconBuildMenu({ size = 24, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        d="M14.3 3.2c1.8 0 3.5.7 4.8 2l1.2 1.2-2.2 2.2-1.2-1.2c-.7-.7-1.7-.9-2.5-.5l4.9 4.9-2.8 2.8-4.9-4.9-6.2 6.2 2 2-2.1 2.1-4.2-4.2 2.1-2.1 2 2 6.2-6.2-2.5-2.5 2.4-2.4c.9-.9 2-1.4 3.1-1.4Z"
      />
    </svg>
  );
}

export function IconArrowDown({ size = 18, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path fill="currentColor" d="M9 3h6v9.5h4.5L12 21 4.5 12.5H9V3Z" />
    </svg>
  );
}

export function IconArrowUp({ size = 18, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path fill="currentColor" d="M9 21h6v-9.5h4.5L12 3 4.5 11.5H9V21Z" />
    </svg>
  );
}

export function IconChevronLeft({ size = 18, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <polygon fill="currentColor" points="16,4 7,12 16,20" />
    </svg>
  );
}

export function IconChevronRight({ size = 18, className = '' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <polygon fill="currentColor" points="8,4 17,12 8,20" />
    </svg>
  );
}

export function IconVolume({
  muted,
  size = 20,
  className = '',
}: IconProps & { muted?: boolean }) {
  if (muted) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path
          fill="currentColor"
          d="M3 9h4.5L13 4v16l-5.5-5H3V9Zm12.8.8 1.8-1.8 2.4 2.4 2.4-2.4 1.8 1.8-2.4 2.4 2.4 2.4-1.8 1.8-2.4-2.4-2.4 2.4-1.8-1.8 2.4-2.4-2.4-2.4Z"
        />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        d="M3 9h4.5L13 4v16l-5.5-5H3V9Zm13.2-1.8c2.2 2.6 2.2 7 0 9.6l-1.9-1.6c1.4-1.7 1.4-4.7 0-6.4l1.9-1.6Zm2.9-2.8c3.6 4.1 3.6 11.1 0 15.2l-1.9-1.7c2.8-3.2 2.8-8.6 0-11.8l1.9-1.7Z"
      />
    </svg>
  );
}
