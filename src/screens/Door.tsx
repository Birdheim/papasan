import Foot from "./Foot";
import SignInButton from "./SignInButton";

type Props = {
  /** Siden er åpnet inne i en annen app, der Google ikke slipper noen inn. */
  inApp: boolean;
  /** Innloggingsvinduet ble lukket eller stoppet. */
  interrupted: boolean;
  /** Siden finner ut hvem som er der. Da er knappen og linja borte, og veggen står, uten ord. */
  away: boolean;
  onSignIn: () => void;
};

/** Døra: veggen på avstand, én knapp og linja under. */
export default function Door({ inApp, interrupted, away, onSignIn }: Props) {
  return (
    <Foot id="door-foot" away={away}>
      {inApp && <p className="notice">Åpne siden i Safari eller Chrome.</p>}
      <p className="notice" role="status">
        {interrupted && "Innloggingen ble avbrutt. Prøv igjen."}
      </p>
      <SignInButton onClick={onSignIn} />
      <p className="door-line">Står du ikke på lista, kommer du ikke inn.</p>
    </Foot>
  );
}
