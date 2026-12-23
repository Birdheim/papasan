/* Typene som siden og Firebase-koden deler. */

/** De fire som slipper inn, og hva hver av dem er.
    - papasan: den gaven er til. Ser månedene som har åpnet, og leverer bevis.
    - herman: har laget utfordringene. Ser alle tolv hele tiden.
    - mor og minstemann: publikum. Ser det samme som Papasan, men leverer ingenting. */
export type Role = "papasan" | "herman" | "mor" | "minstemann";

/** Alle rollene, til å sjekke det som står i guests mot. */
export const ROLES: readonly Role[] = ["papasan", "herman", "mor", "minstemann"];

/** En måneds utfordring, slik den ligger i months/{01..12}. Lydprøven ligger i months/00. */
export type Challenge = { title: string; text: string; place?: string; typeface?: string };

/** Det alle fire kan se om et bevis: at det er levert, når, og om det er delt. changedAt er når
    Papasan endret det sist, og mangler når han ikke har endret det.
    De to siste finnes bare når Herman ser siden slik Papasan ser den (loadTour med trial):
    - trial: et prøvebevis Herman har levert selv. Det ligger for seg selv, i trialProofs.
    - hidden: Papasans eget bevis, som ikke er delt. Måneden er levert, men Herman får ikke
      lese beviset. */
export type ProofStatus = { deliveredAt: Date; shared: boolean; changedAt?: Date; trial?: true; hidden?: true };

/** Én fil i et bevis. path er stien i Storage, type er MIME-typen, size er antall byte. */
export type ProofFile = { path: string; type: string; size: number };

/** Selve beviset: det Papasan skrev, og bildene og videoene. Ligger i proofContents/{01..12},
    for seg selv, så de andre bare får lese det når det er delt.
    thumb er det lille bildet til raden på plakaten, som en data-URL (src/lib/thumb.ts), eller
    null når beviset ikke har noe. Det ligger her og ikke i proofs, så det er akkurat like
    synlig som resten av beviset. */
export type ProofContent = { text: string; files: ProofFile[]; thumb: string | null };

/** Hermans stempel. Ordene på skjermen er RÅTT, GODKJENT og TVILSOMT. */
export type Stamp = "raatt" | "godkjent" | "tvilsomt";
export const STAMPS: readonly Stamp[] = ["raatt", "godkjent", "tvilsomt"];

/** Hermans stempel og kommentar til et delt bevis, slik det ligger i reactions/{01..12}. */
export type Reaction = { stamp: Stamp; comment: string; stampedAt: Date };

/** Én måned på plakaten. challenge er null når serveren ikke har gitt oss den:
    måneden er ikke åpnet, eller dokumentet finnes ikke. reaction er null når Herman ikke
    har stemplet. */
export type TourMonth = {
  n: number;
  challenge: Challenge | null;
  proof: ProofStatus | null;
  reaction: Reaction | null;
};

/** Serveren kan ikke nås: ikke nett, eller ikke svar. */
export class NoContactError extends Error {}
