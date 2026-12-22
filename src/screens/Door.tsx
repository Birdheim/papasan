import Logo from "./Logo";
import SignInButton from "./SignInButton";

type Props = {
  /** Siden er åpnet inne i en annen app, der Google ikke slipper noen inn. */
  inApp: boolean;
  /** Innloggingsvinduet ble lukket eller stoppet. */
  interrupted: boolean;
  onSignIn: () => void;
};

/** Døra: logoen, én knapp og linja under. */
export default function Door({ inApp, interrupted, onSignIn }: Props) {
  return (
    <main className="plain door">
      <h1 className="door-logo">
        <Logo />
      </h1>
      {inApp && <p className="notice">Åpne siden i Safari eller Chrome.</p>}
      <SignInButton onClick={onSignIn} />
      <p className="notice" role="status">
        {interrupted && "Innloggingen ble avbrutt. Prøv igjen."}
      </p>
      <p className="door-line">Står du ikke på lista, kommer du ikke inn.</p>
    </main>
  );
}
