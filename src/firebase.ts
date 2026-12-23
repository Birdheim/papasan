import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore, setLogLevel } from "firebase/firestore/lite";
import type { FirebaseStorage } from "firebase/storage";
import { firebaseConfig, uploadsLive } from "./firebase-config";

/* Koblingen til Firebase: hvem som er logget inn (auth), databasen (db) og filene (Storage).
   Databasen leses med Firestore Lite. Der går hvert spørsmål rett til serveren, og ingenting
   hentes fra et lager på telefonen.
   Med npm run dev:emu går alt til emulatorene på denne maskinen, i liksomprosjektet
   demo-papasan. På den ferdige siden er import.meta.env.DEV false, så der kan det ikke skje. */

const EMULATED = import.meta.env.DEV && import.meta.env.VITE_EMULATORS === "1";

const app = initializeApp(
  EMULATED
    ? {
        apiKey: "demo",
        authDomain: "demo-papasan.invalid",
        projectId: "demo-papasan",
        storageBucket: "demo-papasan.firebasestorage.app",
      }
    : firebaseConfig,
);

/** Kan bevis leveres og vises? Alltid med emulatorene, ellers først når Storage er slått på. */
export const proofsOn = EMULATED || uploadsLive;

export const auth = getAuth(app);
export const db = getFirestore(app);

/* Sier serveren nei, skriver Firestore selv hele spørsmålet i konsollen, med teksten i beviset.
   Siden skriver sine egne koder (ask og codeOf i src/data/server.ts), og de sier nok. */
setLogLevel("silent");

if (EMULATED) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
}

/** Storage, og verktøyene som hører til (ref, uploadBytesResumable og de andre). */
export type StorageKit = { sdk: typeof import("firebase/storage"); storage: FirebaseStorage };

let kit: Promise<StorageKit> | undefined;

/** Henter Storage: et bevis skal vises eller leveres. Koden for Storage er stor, så den
    lastes ikke sammen med resten av siden. Avvises når den ikke lar seg hente, og prøver da
    på nytt neste gang. */
export function loadStorage(): Promise<StorageKit> {
  kit ??= import("firebase/storage").then(
    (sdk) => {
      const storage = sdk.getStorage(app);
      if (EMULATED) sdk.connectStorageEmulator(storage, "127.0.0.1", 9199);
      return { sdk, storage };
    },
    (error: unknown) => {
      /* Uten nett feiler hentingen. Da skal ikke feilen bli stående til siden lastes på nytt. */
      kit = undefined;
      throw error;
    },
  );
  return kit;
}

/** Henter koden for Storage på forhånd, når bevis er slått på. Fila med koden får nytt navn
    hver gang siden legges ut, og den gamle fjernes. En fane som har stått åpen siden før,
    ville ellers ikke funnet den idet han leverer. Sier aldri fra: går det ikke nå, prøver
    loadStorage igjen når noen trenger den. */
export function preloadStorage(): void {
  if (proofsOn) loadStorage().catch(() => {});
}
