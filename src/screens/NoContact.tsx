import { useEffect, useRef } from "react";
import Foot from "./Foot";

type Props = { onRetry: () => void };

/** Serveren svarer ikke. */
export default function NoContact({ onRetry }: Props) {
  /* Skjermen kommer av seg selv. Fokus på setningen gjør at en skjermleser sier den. */
  const message = useRef<HTMLHeadingElement>(null);
  useEffect(() => message.current?.focus({ preventScroll: true }), []);

  return (
    <Foot>
      <h2 className="notice" tabIndex={-1} ref={message}>
        Får ikke kontakt.
      </h2>
      <button type="button" className="button" onClick={onRetry}>
        PRØV IGJEN
      </button>
    </Foot>
  );
}
