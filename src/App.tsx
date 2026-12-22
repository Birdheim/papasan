import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import Backstage from "./screens/Backstage";
import Poster from "./screens/Poster";
import ProofDesk from "./screens/ProofDesk";
import TicketSheet from "./screens/TicketSheet";
import Gate from "./session/Gate";
import { SessionProvider } from "./session/SessionProvider";

/* Sidene. HashRouter gir adresser som /#/..., som virker på GitHub Pages uten ekstra oppsett.
   Døra (Gate) står foran alt: ingen av sidene under vises før gjesten står på lista.
   Plakaten er forsiden. Billetten for en måned legger seg over plakaten på /m/3.
   Skranken (ProofDesk) står over sidene: der ligger bevisskjemaene og leveringen, så de ikke
   blir borte når en billett lukkes eller han går tilbake midt i en opplasting.
   De gamle skjermene i src/pages og src/components er ikke i bruk, men ligger der ennå. */
export default function App() {
  return (
    <SessionProvider>
      <HashRouter>
        <Gate>
          <ProofDesk>
            <Routes>
              <Route path="/" element={<Poster />}>
                <Route path="m/:n" element={<TicketSheet />} />
              </Route>
              <Route path="/backstage" element={<Backstage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </ProofDesk>
        </Gate>
      </HashRouter>
    </SessionProvider>
  );
}
