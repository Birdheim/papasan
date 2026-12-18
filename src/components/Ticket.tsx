import type { ReactNode } from "react";
import { two } from "../lib/tour";

type Props = {
  /** Måneden billetten gjelder, 1 til 12. */
  month: number;
  className?: string;
  children: ReactNode;
};

/** Den hvite billetten: det røde båndet øverst med billettnummeret, innholdet, og korn i papiret. */
export default function Ticket({ month, className, children }: Props) {
  return (
    <div className={className ? `ticket ${className}` : "ticket"}>
      <div className="ticket-band">
        <span className="ticket-band-title">PAPASAN PÅ TURNÉ 2027</span>
        <span className="mono">NR. {two(month)} / 12</span>
      </div>
      {children}
      <svg aria-hidden="true" className="grain grain--paper">
        <rect width="100%" height="100%" filter="url(#grain)" />
      </svg>
    </div>
  );
}
