import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { now } from "../lib/clock";
import { currentMonth } from "../lib/poster";
import Poster from "../screens/Poster";
import { useTour } from "../tour/context";
import type { TourMonth } from "../types";
import { LOW, pose, walkFrames, type Pose } from "./pose";
import { calm, markArrived, markTapeOff, tapeIsOff } from "./seen";
import { layTape, type Slab } from "./tape";
import { WALL_WIDTH, createWall, wallView, type Wall } from "./wall";

/** far: veggen på avstand, som fra døra. walking: på vei bort. near: foran plakaten. */
export type Phase = "far" | "walking" | "near";

type Props = {
  phase: Phase;
  onPhase: (phase: Phase) => void;
  /** Månedene som skal stå på arket, eller null: da er alle tolv navn teipet over. */
  months: TourMonth[] | null;
  /** Han kan gå bort til plakaten. */
  go: boolean;
  /** Noe ligger over plakaten: forklaringen, en billett eller Backstage. */
  covered: boolean;
};

/* Gangen, og hvor lenge veggen står stille før den. */
const WALK_MS = 1700;
const BEAT_MS = 300;
/* Et trykk så kort etter at gangen begynte, avslutter den ikke: det er dobbelttrykket på knappen. */
const GUARD_MS = 400;
/* Teipen ligger så lenge etter at han er framme. */
const TAPE_HOLD_MS = 300;
/* Veggen får så lang tid på seg. Kommer den ikke, står plakaten der uten gang. */
const WALL_MS = 1500;

const later = (job: () => void) => {
  if ("requestIdleCallback" in window) window.requestIdleCallback(job, { timeout: 600 });
  else setTimeout(job, 200);
};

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
export default function Stage({ phase, onPhase, months, go, covered }: Props) {
  const { role } = useTour();
  const probe = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const walk = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLElement>(null);

  const wall = useRef<Wall | null>(null);
  const wallReady = useRef<Promise<boolean>>(Promise.resolve(false));
  const stand = useRef<Pose>({ scale: 1, y: 0, fade: 127, shrink: 1 });
  /* Arket med teipede navn, og døra med knappen. Avstanden regnes ut fra dem, og endres ikke når
     navnene kommer på arket eller døra har noe annet å si. */
  const doorSheet = useRef(0);
  const doorFoot = useRef(146);
  const slab = useRef<Slab | null>(null);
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
    style.setProperty("--fade-h", `${next.fade.toFixed(0)}px`);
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

  /* Veggen på skjermen akkurat nå, eller alt det siden kan vise herfra. */
  const loadWall = useCallback((all: boolean) => {
    const top = topPad();
    const { scale, y } = stand.current;
    const far = document.documentElement.dataset.screen === "door";
    const from = far ? (-y - top) / scale : (all ? 0 : window.scrollY) - top;
    const to = far
      ? (window.innerHeight - y - top) / scale
      : (all ? Math.max(stage.current!.offsetHeight, window.innerHeight) : window.scrollY + window.innerHeight) - top;
    return wall.current!.load(from, to, !all);
  }, []);

  useLayoutEffect(() => {
    const { dataset } = document.documentElement;
    dataset.screen = phase === "far" ? "door" : "poster";
    if (phase === "walking") dataset.walking = "1";
    else delete dataset.walking;
    if (phase === "far") setPose(!rowsIn);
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

  useLayoutEffect(() => {
    const mine = createWall(box.current!);
    wall.current = mine;
    wallReady.current = loadWall(false);
    void wallReady.current.then(() => later(() => wall.current === mine && void loadWall(true)));
    return () => {
      wall.current = null;
      mine.clear();
    };
  }, [loadWall]);

  /* Navnene er på arket. Er det en ny måned, får den røde teipen sin i det samme bildet, så
     navnet aldri står bart før teipen tas av. */
  useLayoutEffect(() => {
    if (current == null || tapeIsOff(current) || calm()) return;
    slab.current = layTape(sheet.current!);
    return () => {
      slab.current?.remove();
      slab.current = null;
    };
  }, [current]);

  /* Teipen tas av når han står foran plakaten og ingenting ligger over den. Åpner han noe mens
     den dras av, er den ferdig. */
  useEffect(() => {
    const mine = slab.current;
    if (phase !== "near" || covered || current == null || !mine) return;
    mine.pull(hurried.current ? 0 : TAPE_HOLD_MS, () => {
      if (slab.current === mine) slab.current = null;
    });
    markTapeOff(current);
    return () => {
      mine.remove();
      if (slab.current === mine) slab.current = null;
    };
  }, [phase, covered, current]);

  /* Alt er klart: veggen står stille et øyeblikk, og så går han bort til plakaten. Uten gang ved
     lite bevegelse, i et lavt vindu og når veggen ikke er der. */
  useEffect(() => {
    if (phase !== "far" || !go) return;
    let dropped = false;
    const start = async () => {
      const patience = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), WALL_MS));
      const there = await Promise.race([wallReady.current, patience]);
      if (dropped) return;
      hurried.current = false;
      onPhase(calm() || !there || window.innerHeight < LOW ? "near" : "walking");
    };
    const timer = setTimeout(() => void start(), calm() ? 0 : BEAT_MS);
    return () => {
      dropped = true;
      clearTimeout(timer);
    };
  }, [phase, go, onPhase]);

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
    /* I en fane ingen ser på, kommer det ingen bilder. Da er det klokka som avslutter. */
    const clock = setTimeout(() => land(false), WALK_MS + 200);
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
          <Poster ref={sheet} months={months} />
        </div>
      </div>
    </>
  );
}
