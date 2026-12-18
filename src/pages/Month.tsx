import { Navigate, useParams } from "react-router-dom";
import { now } from "../lib/clock";
import { parseMonth } from "../lib/ticket";
import { isOpen } from "../lib/tour";
import Locked from "./Locked";

/** Én måned, /m/1 til /m/12. Hvilken skjerm du får, kommer an på om måneden har åpnet.
    Billetten og den stemplede billetten er ikke bygget ennå, så åpne måneder sender deg til plakaten. */
export default function Month() {
  const month = parseMonth(useParams().n);
  if (month === null || isOpen(month, now())) return <Navigate to="/plakaten" replace />;
  return <Locked month={month} />;
}
