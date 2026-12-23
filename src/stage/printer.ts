import backSrc from "../assets/printer/back.webp";
import frontSrc from "../assets/printer/front.webp";
import headSrc from "../assets/printer/head.webp";

/* Billettskriveren. Når han trykker på et navn, kommer den opp nederst på skjermen og skriver ut
   billetten, linje for linje. Så rives billetten av, og maskinen går ned igjen.
   Maskinen er to bilder: det som er bak papiret, og det som er foran. Det av billetten som ikke er
   skrevet ennå, ligger bak forsiden. Bare transform og opacity beveger seg. */

/* Målene i bildene, i piksler. */
const PICTURE = { w: 1320, h: 800 };
/** Kanten papiret kommer opp bak. */
const LIP = 140;
/** Vinduet der skrivehodet går fram og tilbake. */
const WINDOW = { x: 175, w: 971 };
const HEAD = { w: 176, h: 89, y: 225 };
const LAMP = { x: 206, y: 514, r: 24 };
/** Så bredt papiret er i maskinen. */
const PAPER = 0.905;

const RISE_MS = 340;
const READY_MS = 130;
const TEAR_MS = 90;
const SINK_MS = 380;
/** Hvor lenge hver linje tar. Papiret står stille mens hodet går over, og rykkes så opp. */
const LINES_MS = [165, 155, 145, 135, 125, 115, 110, 105, 100];
/** Så stor del av tiden papiret står. */
const HOLD = 0.45;

const RISE = "cubic-bezier(.2,.75,.25,1)";
const SINK = "cubic-bezier(.5,0,.85,.45)";

export type Printing = {
  /** Når billetten ligger der, og maskinen er borte. Kommer ikke når den er stoppet før det. */
  done: Promise<void>;
  /** Han vil ikke vente. */
  hurry: () => void;
  /** Billetten lukkes midt i. Maskinen går ned sammen med den. */
  leave: (ms: number) => void;
  stop: () => void;
};

const picture = (src: string) => {
  const img = new Image();
  img.alt = "";
  img.decoding = "sync";
  img.src = src;
  return img;
};

let parts: { back: HTMLImageElement; front: HTMLImageElement; head: HTMLImageElement } | null = null;
let ready = false;

/** Henter bildene, så maskinen er klar når han trykker. */
export function loadPrinter(): void {
  if (parts) return;
  const mine = { back: picture(backSrc), front: picture(frontSrc), head: picture(headSrc) };
  parts = mine;
  Promise.all(Object.values(mine).map((img) => img.decode())).then(
    () => {
      ready = true;
    },
    () => {
      /* Kom de ikke, prøves det igjen neste gang. */
      parts = null;
    },
  );
}

/** Billettene som er skrevet ut siden siden ble åpnet. Andre gang går det fortere. */
const printed = new Set<number>();

/** Skriver ut billetten som ligger på laget. null når maskinen ikke er hentet: da må den komme på en
    annen måte. dimmed: plakaten er alt dempet. */
export function printTicket(sheet: HTMLElement, n: number, dimmed: boolean): Printing | null {
  if (!ready || !parts) return null;
  const body = sheet.querySelector<HTMLElement>(".sheet-body")!;
  const slip = body.querySelector<HTMLElement>(".slip")!;
  const close = body.querySelector<HTMLElement>(".sheet-top")!;
  const dim = sheet.querySelector<HTMLElement>(".sheet-dim")!;

  const pace = printed.has(n) ? 0.5 : 1;

  const room = sheet.clientHeight;
  const paper = slip.getBoundingClientRect();
  const width = paper.width / PAPER;
  const k = width / PICTURE.w;
  /* Maskinen står på noe under skjermen, så bunnen av den synes aldri. */
  const lip = room - Math.min((PICTURE.h - LIP) * k - 6, room * 0.26);
  const top = lip - LIP * k;
  const below = room - top + 8;

  const machine = (name: string, ...inside: HTMLElement[]) => {
    const box = document.createElement("div");
    box.className = `printer printer--${name}`;
    box.setAttribute("aria-hidden", "true");
    Object.assign(box.style, {
      top: `${top}px`,
      left: `${paper.left + paper.width / 2 - width / 2}px`,
      width: `${width}px`,
      height: `${PICTURE.h * k}px`,
    });
    box.append(...inside);
    return box;
  };
  const place = (element: HTMLElement, x: number, y: number, w: number, h: number) => {
    Object.assign(element.style, { left: `${x * k}px`, top: `${y * k}px`, width: `${w * k}px`, height: `${h * k}px` });
    return element;
  };
  const lamp = document.createElement("i");
  lamp.className = "printer-lamp";
  /* Papiret mørkner der det går ned bak kanten. */
  const shade = document.createElement("i");
  shade.className = "printer-shade";
  const back = machine("back", parts.back);
  const front = machine(
    "front",
    place(shade, (PICTURE.w * (1 - PAPER)) / 2, LIP - 46, PICTURE.w * PAPER, 50),
    parts.front,
    place(parts.head, WINDOW.x, HEAD.y, HEAD.w, HEAD.h),
    place(lamp, LAMP.x - LAMP.r, LAMP.y - LAMP.r, LAMP.r * 2, LAMP.r * 2),
  );
  body.before(back);
  body.after(front);
  sheet.classList.add("sheet--printing");
  /* En kort billett ligger midt på skjermen. Kommer det mer på den mens den skrives (bildene i et bevis),
     skal den vokse nedover, og ikke flytte seg opp. */
  const tall = slip.offsetHeight;
  slip.style.marginTop = getComputedStyle(slip).marginTop;

  /* Tidslinja. */
  const lines = LINES_MS.map((ms) => ms * pace);
  const start = (RISE_MS + READY_MS) * (pace === 1 ? 1 : 0.75);
  const risen = RISE_MS * (pace === 1 ? 1 : 0.75);
  const written = start + lines.reduce((sum, ms) => sum + ms, 0);
  const torn = written + TEAR_MS;
  const total = torn + SINK_MS;
  const at = (ms: number) => Math.min(1, ms / total);
  const y = (px: number, more = "") => `translateY(${px.toFixed(1)}px)${more}`;

  /* Fra like bak kanten og opp til plassen sin. Er billetten så kort at den kommer helt ut, stopper den
     når den nederste kanten er ved avriveren, og tas resten av veien når den er revet av. */
  const hidden = lip - paper.top + 8;
  const rest = Math.max(0, lip - paper.bottom + 4);
  const weight = lines.map((_, i) => 1 + i * 0.16);
  const whole = weight.reduce((sum, w) => sum + w, 0);

  const paperFrames: Keyframe[] = [
    { offset: 0, transform: y(hidden + below), easing: RISE },
    { offset: at(risen), transform: y(hidden) },
  ];
  const headFrames: Keyframe[] = [{ offset: 0, transform: "translateX(0)" }];
  const shake: Keyframe[] = [
    { offset: 0, transform: y(below), easing: RISE },
    { offset: at(risen), transform: y(0) },
  ];
  const run = (WINDOW.w - HEAD.w) * k;
  let time = start;
  let out = 0;
  lines.forEach((ms, i) => {
    const from = i % 2 === 0 ? 0 : run;
    headFrames.push({ offset: at(time), transform: `translateX(${from.toFixed(1)}px)`, easing: "ease-in-out" });
    shake.push({ offset: at(time + ms * 0.2), transform: y(0) }, { offset: at(time + ms * 0.45), transform: y(1.2) });
    paperFrames.push({ offset: at(time + ms * HOLD), transform: y(hidden + (rest - hidden) * (out / whole)), easing: "ease-out" });
    time += ms;
    out += weight[i];
    paperFrames.push({ offset: at(time), transform: y(hidden + (rest - hidden) * (out / whole)) });
    shake.push({ offset: at(time), transform: y(0) });
  });
  headFrames.push({ offset: at(time), transform: `translateX(${lines.length % 2 === 0 ? 0 : run.toFixed(1)}px)` });
  headFrames.push({ offset: 1, transform: headFrames.at(-1)!.transform });
  /* Rives av: et rykk skrått opp, og så ligger den der. */
  paperFrames.push(
    { offset: at(torn), transform: y(rest - 9, " rotate(-.7deg)"), easing: "cubic-bezier(.3,.2,.3,1)" },
    { offset: at(torn + SINK_MS * 0.8), transform: y(0, " rotate(0deg)") },
    { offset: 1, transform: y(0) },
  );
  shake.push({ offset: at(written + TEAR_MS * 0.6), transform: y(3) }, { offset: at(torn), transform: y(0), easing: SINK }, { offset: 1, transform: y(below) });

  const timing = { duration: total, fill: "both" } as const;
  const motions = [
    slip.animate(paperFrames, timing),
    back.animate(shake, timing),
    front.animate(shake, timing),
    parts.head.animate(headFrames, timing),
    lamp.animate(
      [
        /* scale, og ikke opacity: Safari tegnet den ikke da den ble tent med opacity. */
        { offset: 0, transform: "scale(0)" },
        { offset: at(risen + 20), transform: "scale(0)" },
        { offset: at(risen + 50), transform: "scale(1)" },
        { offset: at(written), transform: "scale(1)" },
        { offset: at(written + 40), transform: "scale(0)" },
        { offset: 1, transform: "scale(0)" },
      ],
      timing,
    ),
    close.animate([{ offset: 0, opacity: 0 }, { offset: at(torn), opacity: 0 }, { offset: 1, opacity: 1 }], timing),
  ];
  if (!dimmed) motions.push(dim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, fill: "backwards" }));

  /* Det første bildet av billetten tar litt tid å tegne. Klokka går fra det er på skjermen, så maskinen
     ikke hopper over veien opp. */
  for (const motion of motions) motion.pause();
  let clock: ReturnType<typeof setTimeout> | undefined;
  let off = false;
  const go = () => {
    if (off) return;
    off = true;
    for (const motion of motions) motion.play();
    /* I en fane som ikke vises, kommer svaret kanskje ikke. */
    clock = setTimeout(finished, total + 500);
  };
  const frame = requestAnimationFrame(() => requestAnimationFrame(go));
  const late = setTimeout(go, 160);

  let finish = () => {};
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let going: Animation[] = [];
  const stop = () => {
    off = true;
    cancelAnimationFrame(frame);
    clearTimeout(late);
    clearTimeout(clock);
    for (const motion of [...motions, ...going]) motion.cancel();
    back.remove();
    front.remove();
    sheet.classList.remove("sheet--printing");
    if (slip.offsetHeight === tall) slip.style.marginTop = "";
  };
  const finished = () => {
    printed.add(n);
    stop();
    finish();
  };
  motions[0].finished.then(finished, () => {});

  return {
    done,
    hurry() {
      for (const motion of motions) motion.updatePlaybackRate(5);
    },
    leave(ms) {
      off = true;
      clearTimeout(clock);
      for (const motion of motions) motion.pause();
      going = [back, front].map((part) =>
        part.animate([{ translate: "0 0" }, { translate: `0 ${below}px` }], { duration: ms, easing: "ease-in", fill: "forwards" }),
      );
    },
    stop,
  };
}
