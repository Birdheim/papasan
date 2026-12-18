import type { ReactNode } from "react";

type Props = {
  /** "poster" er skjermene med logoen øverst. "ticket" er skjermene med tilbakelenke øverst. */
  kind?: "poster" | "ticket";
  children: ReactNode;
};

/** Den svarte bunnen alle skjermene står på, 390 px bred, med korn over. */
export default function Screen({ kind = "poster", children }: Props) {
  return (
    <main className={`screen screen--${kind}`}>
      {children}
      <svg aria-hidden="true" className="grain grain--screen">
        <rect width="100%" height="100%" filter="url(#grain)" />
      </svg>
    </main>
  );
}
