import Logo from "./Logo";
import Steps from "./Steps";

type Props = { onContinue: () => void };

/** Første gang Papasan er inne: slik virker det, én gang, før noe annet. */
export default function FirstVisit({ onContinue }: Props) {
  return (
    <main className="plain">
      <h1 className="door-logo">
        <Logo />
      </h1>
      <Steps />
      {/* VIDERE er foreløpig. Herman har ikke sagt ja til ordet ennå. */}
      <button type="button" className="button" onClick={onContinue}>
        VIDERE
      </button>
    </main>
  );
}
