import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { now } from "../lib/clock";
import { currentMonth } from "../lib/poster";
import Poster from "../screens/Poster";
import { useTour } from "../tour/context";
import type { TourMonth } from "../types";
import { LOW, pose, walkFrames, type Pose } from "./pose";
import { loadPrinter } from "./printer";
import { createRoll, type Roll } from "./roll";
import { calm, markArrived, markTapeOff, tapeIsOff } from "./seen";
import { layTape, type Slab } from "./tape";
import { MONTH_FACES } from "../lib/faces";
import { loadFaces } from "./faces";
import { WALL_WIDTH, createWall, wallView, type Wall } from "./wall";

/** far: veggen på avstand, som fra døra. walking: på vei bort. near: foran plakaten. */
export type Phase = "far" | "walking" | "near";

type Props = {
  phase: Phase;
  onPhase: (phase: Phase) => void;
  /** Hvem siden vises for, eller null når ingen er sluppet inn. Når noen er det, rulles arket sammen. */
  who: string | null;
  /** Månedene som skal stå på arket, eller null: da er alle tolv navn teipet over. Når de er her,
      rulles arket ut igjen, og så går han bort til det. */
  months: TourMonth[] | null;
  /** Noe ligger over plakaten: forklaringen, en billett eller Backstage. */
  covered: boolean;
  /** Teipen tas av hver gang, også når den er tatt av før: Herman ser det Papasan ser første gang. */
  replay: boolean;
};

/* Gangen, og hvor lenge veggen står stille før arket rulles sammen og før han går. Googles vindu bruker
   litt tid på å gli bort. */
const WALK_MS = 1700;
const BEFORE_ROLL_MS = 260;
const BEAT_MS = 220;
/* Et trykk så kort etter at gangen begynte, avslutter den ikke: det er dobbelttrykket på knappen. */
const GUARD_MS = 400;
/* Teipen ligger så lenge etter at han er framme. */
const TAPE_HOLD_MS = 300;
/* Veggen får så lang tid på seg. Kommer den ikke, står plakaten der uten gang. */
const WALL_MS = 1500;
/* Er arket ikke i rullen når navnene kommer, tones det nye arket inn over det gamle. */
const NAMES_MS = 320;
/* Fra plakaten og tilbake til veggen på avstand (LOGG UT, og når Herman bytter side). */
const CUT_MS = 420;

const later = (job: () => void) => {
  if ("requestIdleCallback" in window) window.requestIdleCallback(job, { timeout: 600 });
  else setTimeout(job, 200);
};

/** Kalles når siden er synlig: med en gang, eller når han kommer tilbake til fanen. */
function whenVisible(job: () => void): () => void {
  if (document.visibilityState === "visible") {
    job();
    return () => {};
  }
  const onChange = () => {
    if (document.visibilityState !== "visible") return;
    off();
    job();
  };
  const off = () => document.removeEventListener("visibilitychange", onChange);
  document.addEventListener("visibilitychange", onChange);
  return off;
}

/** Trykket som avslutter gangen, gjør ingenting annet. Klikket etter det blir borte, så det ikke
    åpner det som nå ligger under fingeren. */
function swallowClick() {
  const stop = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const off = () => {
    window.removeEventListener("click", stop, true);
    window.removeEventListener("pointerup", up, true);
    window.removeEventListener("pointercancel", up, true);
  };
  const up = () => setTimeout(off, 120);
  window.addEventListener("click", stop, true);
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", up, true);
  setTimeout(off, 3000);
}

/** Veggen og arket på den. De står der hele tiden, fra døra til plakaten, så det er det samme
    arket han ser på avstand og går bort til. */
export default function Stage({ phase, onPhase, who, months: ready, covered, replay }: Props) {
  const { role } = useTour();
  const probe = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const walk = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const hang = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLElement>(null);

  const wall = useRef<Wall | null>(null);
  const wallReady = useRef<Promise<boolean>>(Promise.resolve(false));
  const stand = useRef<Pose>({ scale: 1, y: 0, shrink: 1 });
  /* Arket med teipede navn, og døra med knappen. Avstanden regnes ut fra dem, og endres ikke når
     navnene kommer på arket eller døra har noe annet å si. */
  const doorSheet = useRef(0);
  const doorFoot = useRef(146);
  const slab = useRef<Slab | null>(null);
  /* Arket slik det var før navnene kom. */
  const before = useRef<HTMLElement | null>(null);
  /* Rullen, mens arket er på vei opp i den, henger i den eller er på vei ut. */
  const roll = useRef<Roll | null>(null);
  /* Ferdig når arket er rullet ut. */
  const rolled = useRef<Promise<void>>(Promise.resolve());
  /* Den arket er rullet sammen for. Navnene kommer på arket først da, så han aldri ser det skifte. */
  const [woundFor, setWoundFor] = useState<string | null>(null);
  if (woundFor != null && (woundFor !== who || phase === "near")) setWoundFor(null);
  const wound = who != null && woundFor === who;
  const months = phase !== "far" || wound ? ready : null;
  /* Han avsluttet gangen selv. Da venter ikke teipen. */
  const hurried = useRef(false);
  /* Hvor han sto sist. */
  const stood = useRef(phase);

  const rowsIn = months != null;
  const current = months != null && role != null ? currentMonth(months, role, now()) : null;

  const topPad = () => parseFloat(getComputedStyle(walk.current!).paddingTop) || 0;

  const setPose = useCallback((measure: boolean) => {
    if (measure) doorSheet.current = sheet.current!.offsetHeight;
    doorFoot.current = document.getElementById("door-foot")?.offsetHeight ?? doorFoot.current;
    const view = wallView();
    const next = pose({
      width: window.innerWidth,
      height: window.innerHeight,
      top: topPad(),
      foot: doorFoot.current,
      sheet: doorSheet.current,
      wall: WALL_WIDTH[view],
      phone: view === "phone",
    });
    stand.current = next;
    const { style } = document.documentElement;
    style.setProperty("--door-s", next.scale.toFixed(4));
    style.setProperty("--door-y", `${next.y.toFixed(1)}px`);
    style.setProperty("--door-k", next.shrink.toFixed(4));
  }, []);

  /* Får arket plass i vinduet, er siden akkurat ett vindu. Det er det lille vinduet som teller
     (Safari med stolpene ute), så svaret ikke skifter når de folder seg bort. */
  const fit = useCallback(() => {
    const small = probe.current!.offsetHeight || window.innerHeight;
    const fits = topPad() + sheet.current!.offsetHeight + 11 <= small;
    document.documentElement.classList.toggle("fits", fits);
  }, []);

  /* Veggen på skjermen akkurat nå, eller hele. */
  const loadWall = useCallback((all: boolean) => {
    if (all) return wall.current!.load(-Infinity, Infinity, false);
    const top = topPad();
    const { scale, y } = stand.current;
    const far = document.documentElement.dataset.screen === "door";
    const from = far ? (-y - top) / scale : window.scrollY - top;
    const to = far ? (window.innerHeight - y - top) / scale : window.scrollY + window.innerHeight - top;
    return wall.current!.load(from, to, true);
  }, []);

  useLayoutEffect(() => {
    const { dataset } = document.documentElement;
    dataset.screen = phase === "far" ? "door" : "poster";
    if (phase === "walking") dataset.walking = "1";
    else delete dataset.walking;
    if (phase === "far") {
      setPose(!rowsIn);
      /* Ligger det noe over, er plakaten alt dempet, og da trengs det ikke. */
      if (stood.current !== "far" && !covered && !calm()) {
        stage.current!.animate([{ opacity: 0 }, { opacity: 1 }], { duration: CUT_MS, easing: "ease-out" });
      }
    }
    if (phase === "near") {
      fit();
      if (wall.current) later(() => void loadWall(true));
      /* Han er framme. Nå er det plakaten som skal leses, og ikke knappen som ble borte. */
      if (stood.current !== "near") sheet.current!.focus({ preventScroll: true });
    }
    stood.current = phase;
    /* Bare når han flytter seg. At navnene kommer på arket, endrer ikke avstanden. */
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, setPose, fit, loadWall]);

  /* Noen er sluppet inn: arket rulles sammen, og henger som en rull til navnene er her. Uten rull ved
     lite bevegelse og i et lavt vindu. */
  useLayoutEffect(() => {
    if (phase !== "far" || who == null || wound) return;
    if (calm() || window.innerHeight < LOW) {
      // oxlint-disable-next-line react-hooks/set-state-in-effect
      setWoundFor(who);
      return;
    }
    let dropped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const mine = createRoll(hang.current!, sheet.current!);
    roll.current = mine;
    const off = whenVisible(() => {
      timer = setTimeout(() => void mine.wind().then(() => !dropped && setWoundFor(who)), BEFORE_ROLL_MS);
    });
    return () => {
      dropped = true;
      off();
      clearTimeout(timer);
    };
  }, [phase, who, wound]);

  /* Går han ut, eller kommer det ikke noe svar, rulles arket ut igjen slik det var. */
  useLayoutEffect(
    () => () => {
      void roll.current?.unwind();
      roll.current = null;
    },
    [who],
  );

  /* Navnene kommer på arket. Henger det i rullen, rulles det ut. Ellers blir det gamle arket liggende
     under mens det nye tones inn, så verken navnene eller kanten av arket hopper. */
  useLayoutEffect(() => {
    const now = sheet.current!;
    if (!rowsIn) {
      before.current = now.cloneNode(true) as HTMLElement;
      return;
    }
    if (roll.current) {
      rolled.current = roll.current.unwind();
      roll.current = null;
      return;
    }
    const old = before.current;
    if (!old || calm()) return;
    old.removeAttribute("tabindex");
    old.setAttribute("aria-hidden", "true");
    old.classList.add("poster--before");
    hang.current!.before(old);
    const motions = [
      now.animate([{ opacity: 0 }, { opacity: 1 }], { duration: NAMES_MS, easing: "ease-out" }),
      old.animate([{ opacity: 1 }, { opacity: 0 }], { delay: NAMES_MS, duration: 140, fill: "both" }),
    ];
    const timer = setTimeout(() => old.remove(), NAMES_MS + 160);
    return () => {
      clearTimeout(timer);
      for (const motion of motions) motion.cancel();
      old.remove();
    };
  }, [rowsIn]);

  useLayoutEffect(() => {
    loadFaces(MONTH_FACES);
    const mine = createWall(box.current!);
    wall.current = mine;
    wallReady.current = loadWall(false);
    void wallReady.current.then(() => later(() => wall.current === mine && void loadWall(true)));
    return () => {
      wall.current = null;
      mine.clear();
    };
  }, [loadWall]);

  /* Billettskriveren hentes når det er noe å trykke på. */
  useEffect(() => {
    if (rowsIn && !calm()) later(loadPrinter);
  }, [rowsIn]);

  /* Navnene er på arket. Er det en ny måned, får den røde teipen sin i det samme bildet, så
     navnet aldri står bart før teipen tas av. */
  useLayoutEffect(() => {
    if (current == null || (!replay && tapeIsOff(current)) || calm()) return;
    slab.current = layTape(sheet.current!);
    return () => {
      slab.current?.remove();
      slab.current = null;
    };
  }, [current, replay]);

  /* Teipen tas av når han står foran plakaten og ingenting ligger over den. Åpner han noe mens
     den dras av, er den ferdig. */
  useEffect(() => {
    const mine = slab.current;
    if (phase !== "near" || covered || current == null || !mine) return;
    /* Er han i en annen fane, venter teipen til han er tilbake. Den tas av bare én gang. */
    const off = whenVisible(() => {
      mine.pull(hurried.current ? 0 : TAPE_HOLD_MS, () => {
        if (slab.current === mine) slab.current = null;
      });
      if (!replay) markTapeOff(mine.last);
    });
    return () => {
      off();
      mine.remove();
      if (slab.current === mine) slab.current = null;
    };
  }, [phase, covered, current, replay]);

  /* Alt er klart: veggen står stille et øyeblikk, og så går han bort til plakaten. Uten gang ved
     lite bevegelse, i et lavt vindu og når veggen ikke er der. */
  useEffect(() => {
    if (phase !== "far" || !rowsIn) return;
    let dropped = false;
    const start = async () => {
      const patience = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), WALL_MS));
      const there = await Promise.race([wallReady.current, patience]);
      await rolled.current;
      if (!calm()) await new Promise((resolve) => setTimeout(resolve, BEAT_MS));
      if (dropped) return;
      hurried.current = false;
      onPhase(calm() || !there || window.innerHeight < LOW ? "near" : "walking");
    };
    const off = whenVisible(() => void start());
    return () => {
      dropped = true;
      off();
    };
  }, [phase, rowsIn, onPhase]);

  useLayoutEffect(() => {
    if (phase !== "walking") return;
    /* Teipen legges på nytt, i tilfelle telefonen er snudd siden sist. */
    if (slab.current) {
      slab.current.remove();
      slab.current = layTape(sheet.current!);
    }
    const began = performance.now();
    const width = window.innerWidth;
    const frames = walkFrames(stand.current);
    const motion = walk.current!.animate(frames, { duration: WALK_MS, easing: "linear", fill: "both" });
    void loadWall(true);

    const land = (byHim: boolean) => {
      hurried.current = byHim;
      markArrived();
      onPhase("near");
    };
    motion.finished.then(
      () => land(false),
      () => {},
    );
    /* Klokka går fra det første bildet er tegnet. Går han fra fanen, er han framme når han kommer tilbake. */
    let clock: ReturnType<typeof setTimeout> | undefined;
    motion.ready.then(
      () => {
        if (motion.playState !== "idle") clock = setTimeout(() => land(false), WALK_MS + 200);
      },
      () => {},
    );
    const onHidden = () => {
      if (document.visibilityState === "hidden") land(false);
    };
    document.addEventListener("visibilitychange", onHidden);
    /* Et trykk, en tast eller et rull avslutter gangen med en gang. */
    const hurry = (event: Event) => {
      if (performance.now() - began < GUARD_MS) return;
      if (event.type === "pointerdown") swallowClick();
      land(true);
    };
    const turned = () => {
      if (window.innerWidth !== width) land(true);
    };
    const events = ["pointerdown", "keydown", "wheel"];
    for (const name of events) window.addEventListener(name, hurry, { passive: true, capture: true });
    window.addEventListener("resize", turned);
    return () => {
      clearTimeout(clock);
      document.removeEventListener("visibilitychange", onHidden);
      for (const name of events) window.removeEventListener(name, hurry, { capture: true });
      window.removeEventListener("resize", turned);
      motion.cancel();
    };
  }, [phase, onPhase, loadWall]);

  /* Arket vokser når månedene kommer og når skriftene er her, og vinduet kan snus. */
  useEffect(() => {
    let width = window.innerWidth;
    const watch = new ResizeObserver(() => {
      fit();
      later(() => wall.current && void loadWall(true));
    });
    watch.observe(sheet.current!);
    const onResize = () => {
      const turned = window.innerWidth !== width;
      width = window.innerWidth;
      if (document.documentElement.dataset.screen === "door") setPose(sheet.current!.classList.contains("poster--door"));
      if (turned) fit();
      if (wall.current) void loadWall(true);
    };
    window.addEventListener("resize", onResize);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", onResize);
    };
  }, [fit, setPose, loadWall]);

  return (
    <>
      <div className="small-window" ref={probe} aria-hidden="true" />
      {/* Før han er framme, og når noe ligger over, kan ingenting på arket trykkes eller leses opp. */}
      <div className="stage" ref={stage} inert={covered || (rowsIn && phase !== "near")}>
        <div className="walk" ref={walk}>
          <div className="wall" ref={box} aria-hidden="true" />
          <div className="hang" ref={hang}>
            <div>
              <Poster ref={sheet} months={months} />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
