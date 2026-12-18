import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import Arrow from "./Arrow";

/** Lenken øverst til venstre som tar deg ett steg tilbake, for eksempel til plakaten. */
export default function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link className="back-link" to={to}>
      <Arrow direction="left" size={16} stroke={2.5} />
      {children}
    </Link>
  );
}
