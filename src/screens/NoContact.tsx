import { useEffect, useRef } from "react";
import Logo from "./Logo";

type Props = { onRetry: () => void };

/** Serveren svarer ikke. */
export default function NoContact({ onRetry }: Props) {
  /* Skjermen kommer av seg selv. Fokus på setningen gjør at en skjermleser sier den. */
  const message = useRef<HTMLHeadingElement>(null);
  useEffect(() => message.current?.focus(), []);

  return (
    <main className="plain door">
      <div className="door-logo">
        <Logo />
      </div>
      <h1 className="refused" tabIndex={-1} ref={message}>
        Får ikke kontakt.
      </h1>
      <button type="button" className="button" onClick={onRetry}>
        PRØV IGJEN
      </button>
    </main>
  );
}
