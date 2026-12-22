/* Skranken: der bevisskjemaene ligger mens billettene åpnes og lukkes. Ett skjema per måned,
   og budet (courier.ts) leverer ett om gangen.
   Skjemaet lå før i billetten og ble borte med den. Gikk han tilbake til plakaten midt i en
   opplasting, var filene, teksten og valget tapt, og opplastingen stoppet uten et ord. Her
   blir alt liggende til beviset er levert.
   Hva som skjer inne i et skjema, står i proof-form.ts. Her står hvilket skjema det gjelder,
   hva et svar om turnéen gjør med dem, og hvor han må være mens noe er på vei opp. */

import type { CourierEvents } from "./courier";
import { emptyForm, formReducer, isGuarded, type FormAction, type FormFile, type FormState } from "./proof-form";

export type Desk<F extends FormFile> = {
  /** Skjemaene han har begynt på, etter måned. En måned som ikke står her, har et tomt skjema. */
  forms: ReadonlyMap<number, FormState<F>>;
  /** Månedene turnéen viste et bevis for, sist den ble hentet. */
  delivered: readonly number[];
};

export type DeskEvent<F extends FormFile> =
  /** Noe skjer med skjemaet for én måned: han endrer noe, eller budet sier fra. */
  | { type: "form"; n: number; action: FormAction<F> }
  /** Turnéen er hentet. delivered er månedene som har et bevis. */
  | { type: "tour"; delivered: readonly number[] };

export function emptyDesk<F extends FormFile>(): Desk<F> {
  return { forms: new Map(), delivered: [] };
}

/* Det tomme skjemaet alle måneder begynner med. Det samme hver gang, så et skjema ingen har
   rørt, ikke ser endret ut. */
const BLANK: FormState<never> = emptyForm();

/** Skjemaet for måneden, slik han forlot det. */
export function formAt<F extends FormFile>(desk: Desk<F>, n: number): FormState<F> {
  return desk.forms.get(n) ?? BLANK;
}

/** Måneden som har et bevis på vei opp, eller null. Budet tar ett om gangen, så det er høyst én. */
export function sendingMonth(desk: Desk<FormFile>): number | null {
  for (const [n, form] of desk.forms) {
    if (isGuarded(form)) return n;
  }
  return null;
}

/** Hvor må han være akkurat nå? Mens et bevis er på vei opp, er det på billetten for den
    måneden: der står opplastingen, og AVBRYT er veien ut. Svaret er måneden han skal føres
    tilbake til, eller null når han står der alt, eller ingenting er på vei opp.
    open er måneden billetten som er oppe, gjelder. Den er null når ingen billett er oppe:
    plakaten, backstage, eller en adresse som ikke finnes. */
export function heldAt(desk: Desk<FormFile>, open: number | null): number | null {
  const n = sendingMonth(desk);
  return n != null && n !== open ? n : null;
}

/** Måneden som lastes opp selv om turnéen alt viser et bevis for den, eller null. Det skjer
    når et tidligere forsøk kom fram likevel, eller han leverte fra en annen telefon. Da er
    opplastingen til ingen nytte: serveren vil nekte den, og billetten viser alt beviset, uten
    AVBRYT. Den skal stoppes, så han ikke holdes fast på billetten mens den går. */
export function overtaken(desk: Desk<FormFile>): number | null {
  const n = sendingMonth(desk);
  return n != null && desk.delivered.includes(n) ? n : null;
}

/** Alle filene som ligger på skranken, i alle skjemaene. */
export function filesOn<F extends FormFile>(desk: Desk<F>): F[] {
  return [...desk.forms.values()].flatMap((form) => form.files);
}

/** Filene som lå på skranken før, og ikke gjør det nå: han tok dem bort, eller skjemaet de lå
    i, er ferdig. Forhåndsvisningene deres skal slippes fra minnet. */
export function gone<F extends FormFile>(before: Desk<F>, now: Desk<F>): F[] {
  const out: F[] = [];
  for (const [n, form] of before.forms) {
    const files = formAt(now, n).files;
    if (files === form.files) continue;
    const still = new Set(files.map((file) => file.id));
    for (const file of form.files) {
      if (!still.has(file.id)) out.push(file);
    }
  }
  return out;
}

/** Månedene som har et bevis, slik turnéen viser dem. */
export function deliveredIn(months: readonly { n: number; proof: unknown }[]): number[] {
  return months.filter((month) => month.proof != null).map((month) => month.n);
}

/** Et skjema er ferdig når turnéen viser et bevis for måneden. Unntaket er mens noe er på
    vei opp: da får budet si sitt først, så han ikke mister opplastingen han ser på. */
function finished(form: FormState<FormFile>, delivered: boolean): boolean {
  return delivered && !isGuarded(form);
}

/** Det som skjer på skranken.
    - form: hendelsen går til skjemaet for måneden. De andre månedene røres ikke.
    - tour: et skjema for en måned som har fått et bevis, er ferdig og tas bort, enten han
      leverte herfra eller fra en annen telefon. Et skjema som nettopp er levert herfra uten at
      turnéen viser beviset (skal ikke skje), går tilbake til å være et skjema.
    Det siste skjer bare når turnéen svarer. Svaret vi hadde fra før, er eldre enn leveringen
    og sier ingenting om den. */
export function deskReducer<F extends FormFile>(desk: Desk<F>, event: DeskEvent<F>): Desk<F> {
  if (event.type === "form") {
    const before = formAt(desk, event.n);
    const after = formReducer(before, event.action);
    if (after === before) return desk;
    const done = finished(after, desk.delivered.includes(event.n));
    if (done && !desk.forms.has(event.n)) return desk;
    const forms = new Map(desk.forms);
    if (done) forms.delete(event.n);
    else forms.set(event.n, after);
    return { ...desk, forms };
  }

  /* Kopieres først når noe faktisk endrer seg. */
  let forms: Map<number, FormState<F>> | null = null;
  for (const [n, form] of desk.forms) {
    const delivered = event.delivered.includes(n);
    const next = delivered ? (finished(form, true) ? null : form) : formReducer(form, { type: "missing" });
    if (next === form) continue;
    forms ??= new Map(desk.forms);
    if (next) forms.set(n, next);
    else forms.delete(n);
  }
  return { forms: forms ?? desk.forms, delivered: [...event.delivered] };
}

/** Det budet sier fra om under en levering, ført inn på skjemaet for måneden. reload henter
    turnéen på nytt. */
export function deliveryEvents<F extends FormFile>(
  n: number,
  tell: (event: DeskEvent<F>) => void,
  reload: () => void,
): CourierEvents {
  const form = (action: FormAction<F>) => tell({ type: "form", n, action });
  return {
    started: () => form({ type: "send" }),
    progress: ({ sent, total }) => form({ type: "progress", sent, total }),
    /* Opplastingen blir stående på 100 til turnéen har svart. Da viser billetten beviset. */
    delivered: () => {
      form({ type: "delivered" });
      reload();
    },
    stopped: (why) => {
      form({ type: why });
      /* Nektet serveren, for eksempel fordi måneden alt er levert fra en annen telefon, er
         det serveren som vet hva billetten skal vise. */
      if (why === "refused") reload();
    },
    /* Han rakk å trykke AVBRYT, men beviset ble skrevet likevel. Da er det levert, og
       billetten skal vise det serveren har. */
    deliveredLate: reload,
  };
}
