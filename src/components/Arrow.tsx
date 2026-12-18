type Props = {
  direction: "left" | "right";
  /** Bredde og høyde i px. */
  size: number;
  /** Strektykkelse, slik den står i tegningene. */
  stroke: number;
};

/** Pilen i tilbakelenker og i de hvite blokkene du trykker på. */
export default function Arrow({ direction, size, stroke }: Props) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke}>
      <path d={direction === "right" ? "M5 12h14M13 6l6 6-6 6" : "M19 12H5M11 6l-6 6 6 6"} />
    </svg>
  );
}
