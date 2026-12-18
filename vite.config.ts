import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  /* Siden ligger på birdheim.github.io/papasan/. Den adressen står i QR-kodene på papirbillettene,
     så den kan ikke endres etter at billettene er trykket. */
  base: "/papasan/",
});
