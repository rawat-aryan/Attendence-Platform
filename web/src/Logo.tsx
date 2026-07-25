/** Placeholder brand mark — a check in a rounded tile, drawn in the brand
 *  colour. Swap the SVG here (and the favicon in index.html, and
 *  `ic_launcher_foreground.xml` on Android) when a real logo arrives. */

export function Logo({ className = "size-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="8" className="fill-primary" />
      <path
        d="M9 16.5l4.5 4.5L23 11.5"
        fill="none"
        className="stroke-primary-foreground"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={className}>
      <span className="flex items-center gap-2">
        <Logo className="size-7" />
        <span className="text-base font-semibold tracking-tight">Attendance</span>
      </span>
    </span>
  );
}
