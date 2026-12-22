import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  /* Siden ligger på birdheim.github.io/papasan/. */
  base: "/papasan/",
});
