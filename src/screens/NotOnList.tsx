import { useEffect, useRef } from "react";
import Foot from "./Foot";
import SignInButton from "./SignInButton";

type Props = { interrupted: boolean; onSignIn: () => void };

/** Den som ikke står på lista, får se den: fire navn, strøket over, og stempelet som slås ned.
    Knappen står der, så riktig konto kan velges. */
export default function NotOnList({ interrupted, onSignIn }: Props) {
  /* Skjermen kommer av seg selv. Fokus på setningen gjør at en skjermleser sier den. */
  const message = useRef<HTMLHeadingElement>(null);
  useEffect(() => message.current?.focus({ preventScroll: true }), []);

  return (
    <>
      <div className="held">
        <div className="slip torn guest-list">
          <h2 className="guest-verdict" tabIndex={-1} ref={message}>
            DU står ikke på lista.
          </h2>
          <p>Lista har fire navn.</p>
          <ul className="guest-names" aria-hidden="true">
            <li />
            <li />
            <li />
            <li />
          </ul>
          <p>Ingen av dem er ditt.</p>
          <p className="stamp stamp--slam">AVVIST</p>
        </div>
      </div>
      <Foot>
        <p className="notice" role="status">
          {interrupted && "Innloggingen ble avbrutt. Prøv igjen."}
        </p>
        <SignInButton onClick={onSignIn} />
      </Foot>
    </>
  );
}
