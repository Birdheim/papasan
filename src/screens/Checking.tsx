import Logo from "./Logo";

/** Mens siden finner ut hvem som er der: svart skjerm med logoen, ingen tekst. */
export default function Checking() {
  return (
    <main className="plain door" aria-busy="true">
      <div className="door-logo">
        <Logo />
      </div>
    </main>
  );
}
