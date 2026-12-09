/** The game's mark: a square board won by three crosses on the rising diagonal.
    Colors come from theme tokens (see .logo-* in theme.css), so it follows the
    light and dark themes. public/favicon.svg is the same drawing with fixed colors. */
export function Logo({ size, className }: { size: number; className?: string }) {
  return (
    <svg
      className={className ? `logo-mark ${className}` : "logo-mark"}
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
    >
      <rect className="logo-frame" x="8" y="8" width="48" height="48" rx="4" strokeWidth="3.2" />
      <path className="logo-grid" d="M24 11v42M40 11v42M11 24h42M11 40h42" strokeWidth="1.8" />
      <path className="logo-line" d="M12.5 51.5L51.5 12.5" strokeWidth="2" strokeLinecap="round" />
      <path
        className="logo-cross"
        d="M12.2 44.2l7.6 7.6m0-7.6l-7.6 7.6M28.2 28.2l7.6 7.6m0-7.6l-7.6 7.6M44.2 12.2l7.6 7.6m0-7.6l-7.6 7.6"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}
