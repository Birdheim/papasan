/* Blokka fra Firebase-konsollen (Prosjektinnstillinger, Dine apper). Den er ikke hemmelig og kan
   ligge i git: den sier bare hvilket prosjekt siden snakker med. Det er sikkerhetsreglene
   (firestore.rules) som bestemmer hvem som får lese hva. */
export const firebaseConfig = {
  apiKey: "AIzaSyCf61GhXa-OHpriO5UFrhaYaOejLSytXrQ",
  authDomain: "papasan-4b957.firebaseapp.com",
  projectId: "papasan-4b957",
  storageBucket: "papasan-4b957.firebasestorage.app",
  messagingSenderId: "311545859022",
  appId: "1:311545859022:web:8c95364ac40f4e2809799f",
};

/* Kan bevis leveres og vises? Storage og begge regelfilene ble lagt ut 23. desember 2026. Står
   bryteren av, ser Papasan skjemaet uten å kunne levere, det leses ikke noe som har med
   bevisenes innhold å gjøre, og Hermans prøver blir på telefonen (src/data/rehearsal.ts).
   Endres reglene, legges de ut med npm run deploy:storage-rules og npm run deploy:rules. */
export const uploadsLive = true;
