import { defineConfig } from "vitest/config";

/* Testene som trenger emulatorene. De kjøres med npm run test:rules, som starter emulatorene
   først. npm test ser dem ikke: filene heter .emu.ts og ligger utenfor src. */
export default defineConfig({
  test: {
    include: ["rules-tests/**/*.emu.ts"],
    /* Slik velger src/firebase.ts emulatorene, akkurat som med npm run dev:emu. */
    env: { VITE_EMULATORS: "1" },
    /* Filene deler én database, så de kjøres etter hverandre. */
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
