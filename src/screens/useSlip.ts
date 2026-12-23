import { useCallback, useLayoutEffect, useRef } from "react";
import { calm } from "../stage/seen";

/* Papiret som legges over plakaten: billetten, Backstage og «slik virker det». Det glir opp fra
   bunnen mens plakaten under dempes, og glir ned igjen. */

const IN_MS = 320;
const OUT_MS = 200;

const UP = [{ transform: "translateY(100vh)" }, { transform: "translateY(0)" }];
const DOWN = [{ transform: "translateY(0)" }, { transform: "translateY(100vh)" }];

function slide(sheet: HTMLElement, up: boolean): Animation[] {
  const body = sheet.querySelector<HTMLElement>(".sheet-body")!;
  const dim = sheet.querySelector<HTMLElement>(".sheet-dim")!;
  return up
    ? [
        body.animate(UP, { duration: IN_MS, easing: "cubic-bezier(.2,.75,.25,1)", fill: "backwards" }),
        dim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: IN_MS * 0.7, fill: "backwards" }),
      ]
    : [
        body.animate(DOWN, { duration: OUT_MS, easing: "cubic-bezier(.5,0,.9,.5)", fill: "forwards" }),
        dim.animate([{ opacity: 1 }, { opacity: 0 }], { duration: OUT_MS, fill: "forwards" }),
      ];
}

/** sheet settes på laget. leave lar papiret gli ned, og gjør så det som skal skje etterpå.
    onLaid kalles når papiret ligger der og dekker plakaten. */
export function useSlip(onLaid?: () => void) {
  const sheet = useRef<HTMLDivElement>(null);
  const leaving = useRef(false);
  const laid = useRef(onLaid);
  const after = useRef<ReturnType<typeof setTimeout>>(undefined);

  useLayoutEffect(() => {
    /* Siden under skal ikke rulle. */
    document.documentElement.dataset.ticket = "open";
    const still = calm();
    /* En adresse uten billett (#/m/13) sendes til plakaten, og har ikke noe papir. */
    const motions = still || !sheet.current ? [] : slide(sheet.current, true);
    const timer = setTimeout(() => laid.current?.(), still ? 0 : IN_MS);
    return () => {
      clearTimeout(timer);
      /* Er papiret borte før det har glidd ned (Tilbake-knappen), er det ikke mer å gjøre. */
      clearTimeout(after.current);
      for (const motion of motions) motion.cancel();
      delete document.documentElement.dataset.ticket;
    };
  }, []);

  const leave = useCallback((then: () => void) => {
    if (leaving.current) return;
    leaving.current = true;
    if (calm() || !sheet.current) return then();
    slide(sheet.current, false);
    after.current = setTimeout(then, OUT_MS);
  }, []);

  return { sheet, leave };
}
