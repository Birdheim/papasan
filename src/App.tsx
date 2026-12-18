import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import Filters from "./components/Filters";
import Intro from "./pages/Intro";
import Login from "./pages/Login";
import Month from "./pages/Month";
import Poster from "./pages/Poster";

/* Sidene. HashRouter gir adresser som /#/..., som virker på GitHub Pages uten ekstra oppsett.
   En ny side er en ny fil i src/pages og en ny <Route> her.
   Plakaten ligger på /plakaten til innloggingen er på plass. Da blir den forsiden. */
export default function App() {
  return (
    <HashRouter>
      <Filters />
      <Routes>
        <Route path="/" element={<Login />} />
        <Route path="/plakaten" element={<Poster />} />
        <Route path="/hva-er-dette" element={<Intro />} />
        <Route path="/m/:n" element={<Month />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  );
}
