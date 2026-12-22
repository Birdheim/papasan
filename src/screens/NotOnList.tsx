import { useEffect, useRef } from "react";
import Logo from "./Logo";
import SignInButton from "./SignInButton";

type Props = { interrupted: boolean; onSignIn: () => void };

/** Den som ikke står på lista. Knappen står der, så riktig konto kan velges. */
export default function NotOnList({ interrupted, onSignIn }: Props) {
  /* Skjermen kommer av seg selv. Fokus på setningen gjør at en skjermleser sier den. */
  const message = useRef<HTMLHeadingElement>(null);
  useEffect(() => message.current?.focus(), []);

  return (
    <main className="plain door">
      <div className="door-logo">
        <Logo />
      </div>
      <h1 className="refused" tabIndex={-1} ref={message}>
        DU står ikke på lista.
      </h1>
      <SignInButton onClick={onSignIn} />
      <p className="notice" role="status">
        {interrupted && "Innloggingen ble avbrutt. Prøv igjen."}
      </p>
    </main>
  );
}
