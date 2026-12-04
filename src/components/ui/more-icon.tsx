export default function MoreIcon({ horizontal = false }: { horizontal?: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" stroke="none" aria-hidden="true" focusable="false">
      {[4, 8, 12].map(center => (
        <circle key={center} cx={horizontal ? center : 8} cy={horizontal ? 8 : center} r="1" />
      ))}
    </svg>
  );
}
