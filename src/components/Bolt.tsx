/** Det røde lynet på plakaten. */
export default function Bolt({ width, height }: { width: number; height: number }) {
  return (
    <svg aria-hidden="true" className="bolt" width={width} height={height} viewBox="0 0 16 24">
      <path d="M10 0L1 14h6L5 24l10-15H9z" />
    </svg>
  );
}
