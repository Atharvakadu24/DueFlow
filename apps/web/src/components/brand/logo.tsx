import type { CSSProperties } from "react";

export interface LogoProps {
  readonly variant?: "full" | "mark";
  readonly size?: number;
  readonly monochrome?: boolean;
  readonly className?: string;
  readonly wordmarkClassName?: string;
}

const MARK_VIEWBOX_WIDTH = 224;
const MARK_VIEWBOX_HEIGHT = 190;

export function Logo({
  variant = "full",
  size = 24,
  monochrome = false,
  className = "",
  wordmarkClassName = "",
}: LogoProps) {
  const height = size;
  const width = Math.round((size * MARK_VIEWBOX_WIDTH) / MARK_VIEWBOX_HEIGHT);
  const dotFill = monochrome ? "currentColor" : "#E8A317";
  const svgStyle: CSSProperties = { width: `${width}px`, height: `${height}px` };

  const mark = (
    <svg
      viewBox="0 0 224 190"
      width={width}
      height={height}
      style={svgStyle}
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
      className="shrink-0"
    >
      <rect width="29" height="190" fill="currentColor" />
      <path
        fill="currentColor"
        d="M47 0H129C188 0 224 38 224 95S188 190 129 190H47V166C47 158 53 152 62 152H127C164 152 184 129 184 95S164 38 127 38H47Z"
      />
      <path
        fill="currentColor"
        d="M117 78H108C78 78 53 101 47 126C45 135 49 140 56 139C62 138 65 135 69 129C79 115 94 108 117 108Z"
      />
      <circle cx="152" cy="92" r="23" fill={dotFill} />
    </svg>
  );

  if (variant === "mark") {
    return <span className={`inline-flex shrink-0 items-center ${className}`.trim()}>{mark}</span>;
  }

  return (
    <span className={`inline-flex shrink-0 items-center gap-2 ${className}`.trim()}>
      {mark}
      <span
        className={`font-display font-semibold tracking-tight leading-none ${wordmarkClassName}`.trim()}
      >
        Dueflow
      </span>
    </span>
  );
}
