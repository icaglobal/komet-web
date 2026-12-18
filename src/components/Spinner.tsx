/**
 * A spinning ring beside what is loading. Announced to screen readers as a status; the ring itself
 * is decoration, and stands still for anyone who asks for reduced motion.
 */
export function Spinner({ label, className = '' }: { label: string; className?: string }) {
  return (
    <div className={`loading-status ${className}`.trim()} role="status">
      <span className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
