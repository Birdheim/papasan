import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import Backstage from "./screens/Backstage";
import TicketSheet from "./screens/TicketSheet";
import Gate from "./session/Gate";
import { SessionProvider } from "./session/SessionProvider";

/* Sidene. HashRouter gir adresser som /#/..., som virker på GitHub Pages uten ekstra oppsett.
   Plakaten på veggen (src/stage) står der hele tiden, fra døra og inn. Den er forsiden, og har
   ingen egen rute. Rutene her er det som legges over den: billetten for en måned på /m/3, og
   Backstage. Billetten åpnes også fra arkivet bak passet, og når den lukkes, går han ett steg
   tilbake, til Backstage.
   Døra (Gate) står foran alt: ingen av rutene vises før gjesten står på lista.
   De gamle skjermene i src/pages og src/components er ikke i bruk, men ligger der ennå. */
export default function App() {
  return (
    <SessionProvider>
      <HashRouter>
        <Gate>
          <Routes>
            <Route path="/" element={null} />
            <Route path="/m/:n" element={<TicketSheet />} />
            <Route path="/backstage" element={<Backstage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Gate>
      </HashRouter>
    </SessionProvider>
  );
}
