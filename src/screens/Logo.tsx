import logo from "../assets/logo/papasan-logo-on-black.svg?inline";

/** Den håndtegnede logoen, med linja under. Den ligger i koden, så den er der fra første bilde.
    Bredden settes der den brukes; høyden følger med. */
export default function Logo() {
  return <img className="logo" src={logo} alt="Papasan på turné 2027" width={612} height={309} />;
}
