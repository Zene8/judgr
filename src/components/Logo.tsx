import React from "react";

interface JudgrLogoProps {
  className?: string;
  showWordmark?: boolean;
}

export function JudgrLogo({
  className = "h-8",
  showWordmark = true,
}: JudgrLogoProps) {
  return (
    <div className={`inline-flex items-center gap-1 select-none ${className}`}>
      <svg
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-full w-auto shrink-0 text-brand"
        aria-hidden="true"
      >
        <path d="M16 8C16 7.17157 16.6716 6.5 17.5 6.5H22.5C23.3284 6.5 24 7.17157 24 8V32.5C24 33.3284 23.3284 34 22.5 34H5.5C4.67157 34 4 33.3284 4 32.5V20.5C4 19.6716 4.67157 19 5.5 19H10.5C11.3284 19 12 19.6716 12 20.5V26H16V8Z" fill="currentColor" />
        <rect x="28" y="23" width="8" height="11" rx="1.5" fill="currentColor" opacity="0.55" />
      </svg>
      {showWordmark && (
        <span className="font-display text-2xl leading-none text-ink">
          Judgr
        </span>
      )}
    </div>
  );
}
