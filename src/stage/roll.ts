import { LOW } from "./pose";

/* Plakaten rulles sammen, og rulles ut igjen med navnene på. Når noen er sluppet inn, går arket opp i
   en rull øverst på veggen. Der henger den til månedene er her, og så rulles hele plakaten ut. Slik
   skifter arket aldri mens det synes, og hopper aldri fra én lengde til en annen.
   Bare transform beveger seg. Vinduet (hang) går opp eller ned, og arket inni det like langt den
   andre veien, så arket henger stille mens mer eller mindre av det synes. */

const WIND_MS = 560;
const UNWIND_MS = 1050;

/** Tykkelsen på rullen, i arkets mål. Den samme står i wall.css. */
const THICK = 58;

export type Roll = {
  /** Ruller arket sammen. Ferdig når bare rullen henger der. */
  wind: () => Promise<void>;
  /** Ruller det ut, så langt som arket er nå. Ferdig når det henger der, og rullen er borte. */
  unwind: () => Promise<void>;
};

/** Den siste rullen som ble laget, til den er borte. */
let last: Roll | null = null;

export function createRoll(hang: HTMLElement, sheet: HTMLElement): Roll {
  /* Er en annen på vei ut (han prøvde igjen med en gang), er den ferdig før denne begynner. */
  const previous = last;
  const inner = hang.firstElementChild as HTMLElement;
  const roll = document.createElement("div");
  roll.className = "roll";
  roll.setAttribute("aria-hidden", "true");

  let gone = false;
  let motions: Animation[] = [];
  let clock: ReturnType<typeof setTimeout> | undefined;
  let up: Promise<void> | null = null;
  let out: Promise<void> | null = null;

  const still = () => {
    clearTimeout(clock);
    for (const motion of motions) motion.cancel();
    motions = [];
  };

  /** Fra helt ute til sammenrullet, eller den andre veien. */
  function move(winding: boolean, duration: number, easing: string): Promise<void> {
    still();
    const height = sheet.offsetHeight;
    /* Rullen er tykkest når hele arket er på den, og når det er helt ute, er det ikke noe igjen av den. */
    const at = (part: number, thick: number) => ({
      transform: `translateY(${(part * height - THICK / 2).toFixed(1)}px) scaleY(${thick})`,
      offset: winding ? 1 - part : part,
    });
    const ways: [HTMLElement, Keyframe[]][] = [
      [hang, [{ transform: `translateY(${-height}px)` }, { transform: "translateY(0)" }]],
      [inner, [{ transform: `translateY(${height}px)` }, { transform: "translateY(0)" }]],
      [roll, [at(0, 1), at(0.94, 0.55), at(1, 0)]],
    ];
    hang.after(roll);
    hang.classList.add("hang--rolling");
    hang.classList.remove("hang--wound");
    motions = ways.map(([element, frames]) =>
      element.animate(winding ? frames.toReversed() : frames, { duration, easing, fill: "both" }),
    );
    return new Promise<void>((resolve) => {
      motions[0].finished.then(() => resolve(), () => {});
      /* I en fane som ikke vises, kommer det svaret kanskje ikke. */
      clock = setTimeout(resolve, duration + 300);
    });
  }

  const clear = () => {
    gone = true;
    still();
    roll.remove();
    hang.classList.remove("hang--rolling", "hang--wound");
    if (last === mine) last = null;
  };

  const mine: Roll = {
    wind() {
      up ??= Promise.resolve(previous?.unwind())
        .then(() => (gone ? undefined : move(true, WIND_MS, "cubic-bezier(.45,0,.35,1)")))
        .then(() => {
          if (!gone) hang.classList.add("hang--wound");
        });
      return up;
    },
    /* Er det på vei opp, går det helt opp først, så det aldri hopper. Er det ikke begynt, henger det der
       alt. Er telefonen snudd på tvers, er arket krympet, og da står det der med en gang. */
    unwind() {
      out ??= (up ?? Promise.resolve())
        .then(() => (up && window.innerHeight >= LOW ? move(false, UNWIND_MS, "cubic-bezier(.45,.05,.35,1)") : undefined))
        .then(clear);
      return out;
    },
  };
  last = mine;
  return mine;
}
