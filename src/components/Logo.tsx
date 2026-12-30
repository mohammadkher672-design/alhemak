interface LogoProps {
  className?: string;
}

/**
 * Clean geometric emblem merging a mechanical gear with an electric lightning bolt.
 * Intentionally contains no text or extra marks.
 */
export function Logo({ className = 'w-9 h-9' }: LogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M32 6l3.8 1.2 1.1 5.6a16.4 16.4 0 0 1 4.8 2l4.8-3.3 5.4 5.4-3.3 4.8a16.4 16.4 0 0 1 2 4.8l5.6 1.1v7.6l-5.6 1.1a16.4 16.4 0 0 1-2 4.8l3.3 4.8-5.4 5.4-4.8-3.3a16.4 16.4 0 0 1-4.8 2l-1.1 5.6h-7.6l-1.1-5.6a16.4 16.4 0 0 1-4.8-2l-4.8 3.3-5.4-5.4 3.3-4.8a16.4 16.4 0 0 1-2-4.8l-5.6-1.1v-7.6l5.6-1.1a16.4 16.4 0 0 1 2-4.8l-3.3-4.8 5.4-5.4 4.8 3.3a16.4 16.4 0 0 1 4.8-2l1.1-5.6H32z"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <path
        d="M34.5 18L24.5 34h7.5l-2.5 12 10-16h-7.5l2.5-12z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}
