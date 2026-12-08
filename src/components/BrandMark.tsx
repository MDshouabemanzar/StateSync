export function BrandMark({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="28" height="28" rx="6" fill="#0F172A" />
      <path
        d="M8.5 11.5C8.5 9.84315 9.84315 8.5 11.5 8.5H18.5"
        stroke="#60A5FA"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M16.5 6.5L19 8.5L16.5 10.5"
        stroke="#60A5FA"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M19.5 16.5C19.5 18.1569 18.1569 19.5 16.5 19.5H9.5"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M11.5 17.5L9 19.5L11.5 21.5"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
