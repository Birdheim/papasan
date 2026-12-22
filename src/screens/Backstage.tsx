import { Link } from "react-router-dom";
import Steps from "./Steps";
import { useClose } from "./useClose";

/** Backstage: slik virker det. Arkivet kommer hit senere. */
export default function Backstage() {
  const { onClick } = useClose();
  return (
    <main className="plain">
      <div className="sheet-top">
        <h1 className="backstage-title">BACKSTAGE</h1>
        {/* Lukk er foreløpig. Herman har ikke sagt ja til ordet ennå. */}
        <Link className="close" to="/" replace aria-label="Lukk" onClick={onClick}>
          ×
        </Link>
      </div>
      <Steps />
    </main>
  );
}
