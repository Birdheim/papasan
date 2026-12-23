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

/* Bevis med bilder og video trenger Storage, og det har prosjektet ikke ennå. Fram til
   bryteren står på, viser siden skjemaet for bevis til Papasan, men han kan ikke levere det, og det
   leses ikke noe som har med bevisenes innhold å gjøre. Herman kan prøve alt likevel: prøvene
   hans blir på telefonen (src/data/rehearsal.ts). Rekkefølgen når den skal på:
   1. Slå på Storage i konsollen, i «production mode». «Test mode» står åpent for alle.
   2. npm run deploy:storage-rules, og svar ja når den spør om Storage får lese Firestore.
      Uten det ja-et nekter reglene alt.
   3. npm run deploy:rules. Reglene som ligger ute, er eldre enn firestore.rules her: de kjenner
      ikke det lille bildet i et bevis (thumb) og ikke Hermans prøver, og ville sagt nei til alle
      leveringer.
   4. Først da: true her, og i testen i src/firebase.test.ts. */
export const uploadsLive = false;
