/** One small set of line icons, drawn on a 24px grid with a 2px stroke, so every icon matches. */
const PATHS = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  x: 'M6 6l12 12M18 6L6 18',
  play: 'M8 5.5v13l10.5-6.5z',
  clock: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  hand: 'M12 3v9m0 0l-3-3m3 3l3-3M5 15v2a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4v-2',
  alert:
    'M12 8v5m0 3.5v.5M10.3 3.9L2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  dot: 'M12 12h.01',
  chat: 'M4 5h16v11H9l-5 4z',
  users:
    'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-6 10a6 6 0 0 1 12 0m1-10a3.5 3.5 0 1 0 0-7m2 17a6 6 0 0 0-3-5.2',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4',
  list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  plus: 'M12 5v14M5 12h14',
  chevronDown: 'M6 9l6 6 6-6',
  bolt: 'M13 3L5 13.5h6L10 21l8-10.5h-6z',
  stop: 'M7 7h10v10H7z',
  gavel: 'M14 4l6 6M11 7l6 6M8 10l5-5 6 6-5 5zM10 14l-6 6',
  send: 'M4 12l16-8-6 16-3-7z',
  arrowLeft: 'M19 12H5m6-6l-6 6 6 6',
  pause: 'M8 5v14M16 5v14',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  hash: 'M9 4L7 20M17 4l-2 16M4 9h16M3 15h16',
  sun: 'M12 4v2m0 12v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
  moon: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z',
  monitor: 'M3 4h18v12H3zM8 20h8M12 16v4',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zm10 2l-4.35-4.35',
  terminal: 'M4 17l6-5-6-5m8 12h8',
  code: 'M16 18l6-6-6-6M8 6l-6 6 6 6',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  sidebar: 'M3 4h18v16H3zM9 4v16',
  panelRight: 'M3 4h18v16H3zM15 4v16',
  sparkles:
    'M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
  cpu: 'M7 7h10v10H7zM9 3v4m6-4v4M9 17v4m6-4v4M3 9h4m-4 6h4m10-6h4m-4 6h4',
  globe:
    'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm-9.5 10h19M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z',
  sliders: 'M4 21v-7m0-4V3m8 18v-9m0-4V3m8 18v-5m0-4V3M1 14h6m2-6h6m2 8h6',
  command:
    'M18 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3H6a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 3 3 0 0 0-3-3z',
  layers: 'M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5',
  refresh: 'M21 12a9 9 0 1 1-2.64-6.36L21 8m0-5v5h-5',
  copy: 'M9 9h11v11H9zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  gitBranch:
    'M6 3v12m12-6a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm12-12a9 9 0 0 1-9 9',
  bot: 'M12 3v3m-6 4h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2zm3 4h.01M15 14h.01',
  settings:
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7.4-2.5a7.7 7.7 0 0 0 .1-1l2-1.5-2-3.4-2.4.7a7.5 7.5 0 0 0-1.7-1L14.8 4h-4l-.6 2.3a7.5 7.5 0 0 0-1.7 1l-2.4-.7-2 3.4 2 1.5a7.7 7.7 0 0 0 .1 1l-2 1.5 2 3.4 2.4-.7a7.5 7.5 0 0 0 1.7 1l.6 2.3h4l.6-2.3a7.5 7.5 0 0 0 1.7-1l2.4.7 2-3.4-2-1.5z',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({
  name,
  size = 16,
  label,
  className,
}: {
  name: IconName;
  size?: number;
  /** Set it when the icon carries meaning on its own; otherwise it's hidden from screen readers. */
  label?: string;
  className?: string;
}) {
  const common = {
    viewBox: '0 0 24 24',
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className: `icon ${className ?? ''}`,
  };
  return label ? (
    <svg {...common} role="img">
      <title>{label}</title>
      <path d={PATHS[name]} />
    </svg>
  ) : (
    <svg {...common} aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** The icon that goes with each project and task status, so status never relies on colour. */
export const STATUS_ICON: Record<string, IconName> = {
  planning: 'list',
  running: 'play',
  awaiting_approval: 'hand',
  delegating: 'users',
  succeeded: 'check',
  failed: 'x',
  needs_attention: 'alert',
  cancelled: 'stop',
  pending: 'clock',
  queued: 'clock',
  judging: 'gavel',
  superseded: 'arrowLeft',
};
