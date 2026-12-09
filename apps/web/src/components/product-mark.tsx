/**
 * The product mark: a slashed zero. Deliberately simple and drawn in the
 * current color, so it inherits the accent and survives a rename of the product.
 */
export function ProductMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden className={className} fill="none">
      <rect x="1" y="1" width="18" height="18" rx="5" fill="currentColor" />
      <ellipse cx="10" cy="10" rx="3.6" ry="5" stroke="white" strokeWidth="1.8" />
      <path d="M6.6 14.6 13.4 5.4" stroke="white" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
