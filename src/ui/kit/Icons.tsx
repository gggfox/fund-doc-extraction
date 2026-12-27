import type { ReactNode } from "react";

export type IconName = "check" | "alert" | "person" | "run" | "lock" | "dot" | "sun" | "moon" | "pause" | "play" | "upload" | "up" | "down" | "plus" | "minus";

const PATHS: Record<IconName, ReactNode> = {
  check: <path d="M3 8.5l3.2 3L13 4.5" />,
  alert: (
    <>
      <path d="M8 2.2l6.3 11H1.7z" />
      <path d="M8 6.5v3M8 11.6v.1" />
    </>
  ),
  person: (
    <>
      <circle cx="8" cy="5.2" r="2.6" />
      <path d="M2.8 14c.6-2.8 2.6-4 5.2-4s4.6 1.2 5.2 4" />
    </>
  ),
  run: <path d="M3 8h3l2-4 2 8 2-4h1" />,
  lock: (
    <>
      <rect x="3.2" y="7" width="9.6" height="6.6" />
      <path d="M5.2 7V5.2a2.8 2.8 0 0 1 5.6 0V7" />
    </>
  ),
  dot: <circle cx="8" cy="8" r="2.2" />,
  sun: (
    <>
      <circle cx="8" cy="8" r="2.8" />
      <path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1" />
    </>
  ),
  moon: <path d="M13 9.6A5.4 5.4 0 0 1 6.4 3a5.4 5.4 0 1 0 6.6 6.6z" />,
  pause: <path d="M5.5 3.5v9M10.5 3.5v9" />,
  play: <path d="M5 3.2l7 4.8-7 4.8z" />,
  upload: <path d="M8 11V2.8M4.6 6L8 2.6 11.4 6M2.6 13.4h10.8" />,
  up: <path d="M3.5 10L8 5.5l4.5 4.5" />,
  down: <path d="M3.5 6L8 10.5 12.5 6" />,
  plus: <path d="M8 3v10M3 8h10" />,
  minus: <path d="M3 8h10" />,
};

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
