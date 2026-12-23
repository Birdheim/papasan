import { useCallback, useLayoutEffect, useRef } from "react";
import { LOW } from "../stage/pose";
import { printTicket, type Printing } from "../stage/printer";
import { calm } from "../stage/seen";

/* Papiret som legges over plakaten: billetten, Backstage og «slik virker det». Det glir opp fra
   bunnen mens plakaten under dempes, og glir ned igjen. Billetten skrives ut av billettskriveren
   (src/stage/printer.ts). */

const IN_MS = 320;
const OUT_MS = 200;

const UP = [{ transform: "translateY(100vh)" }, { transform: "translateY(0)" }];
const DOWN = [{ transform: "translateY(0)" }, { transform: "translateY(100vh)" }];

/* Når forrige papir ble borte. Tar et nytt over med en gang (en billett åpnet fra Backstage, og
   tilbake), er plakaten alt dempet, og blir det. */
let goneAt = -Infinity;
const RELAY_MS = 80;

function slide(sheet: HTMLElement, up: boolean, dimmed: boolean): Animation[] {
  const body = sheet.querySelector<HTMLElement>(".sheet-body")!;
  const dim = sheet.querySelector<HTMLElement>(".sheet-dim")!;
  return up
    ? [
        body.animate(UP, { duration: IN_MS, easing: "cubic-bezier(.2,.75,.25,1)", fill: "backwards" }),
        ...(dimmed ? [] : [dim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: IN_MS * 0.7, fill: "backwards" })]),
      ]
    : [
        body.animate(DOWN, { duration: OUT_MS, easing: "cubic-bezier(.5,0,.9,.5)", fill: "forwards" }),
        ...(dimmed ? [] : [dim.animate([{ opacity: 1 }, { opacity: 0 }], { duration: OUT_MS, fill: "forwards" })]),
      ];
}

/* Det andre trykket på raden, når han trykker to ganger, skal ikke avbryte utskriften. */
const GUARD_MS = 350;
/* Trykker han flere ganger for å få billetten fortere, skal ikke det siste trykket lukke den. */
const REST_MS = 450;

/** Et trykk, en tast eller et rull gjør utskriften ferdig med en gang. */
function letHimHurry(printing: Printing): () => void {
  const began = performance.now();
  const width = window.innerWidth;
  const hurry = (event: Event) => {
    if (event.type === "resize" ? window.innerWidth !== width : performance.now() - began > GUARD_MS) printing.hurry();
  };
  const events = ["pointerdown", "keydown", "wheel", "resize"];
  for (const name of events) window.addEventListener(name, hurry, { passive: true, capture: true });
  return () => {
    for (const name of events) window.removeEventListener(name, hurry, { capture: true });
  };
}

/** print er måneden når papiret er en billett som skal skrives ut.
    sheet settes på laget. leave lar papiret gli ned, og gjør så det som skal skje etterpå.
    stayDim: et annet papir tar over, og plakaten er dempet hele tiden.
    settled er sann når papiret ligger der og dekker plakaten. */
export function useSlip(print: number | null = null) {
  const sheet = useRef<HTMLDivElement>(null);
  const leaving = useRef(false);
  const settled = useRef(false);
  const after = useRef<ReturnType<typeof setTimeout>>(undefined);
  const printing = useRef<Printing | null>(null);

  useLayoutEffect(() => {
    /* Siden under skal ikke rulle. */
    document.documentElement.dataset.ticket = "open";
    const still = calm();
    const dimmed = performance.now() - goneAt < RELAY_MS;
    /* En adresse uten billett (#/m/13) sendes til plakaten, og har ikke noe papir. */
    const moving = !still && sheet.current != null;
    const machine =
      moving && print != null && window.innerHeight >= LOW ? printTicket(sheet.current!, print, dimmed) : null;
    printing.current = machine;
    const motions = moving && !machine ? slide(sheet.current!, true, dimmed) : [];
    const settle = () => {
      settled.current = true;
    };
    let timer = machine ? undefined : setTimeout(settle, still ? 0 : IN_MS);
    void machine?.done.then(() => {
      printing.current = null;
      timer = setTimeout(settle, REST_MS);
    });
    const patient = machine && letHimHurry(machine);
    return () => {
      clearTimeout(timer);
      patient?.();
      machine?.stop();
      /* Er papiret borte før det har glidd ned (Tilbake-knappen), er det ikke mer å gjøre. */
      clearTimeout(after.current);
      for (const motion of motions) motion.cancel();
      delete document.documentElement.dataset.ticket;
      goneAt = performance.now();
    };
    /* Bare når papiret legges på. */
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const leave = useCallback((then: () => void, stayDim = false) => {
    if (leaving.current) return;
    leaving.current = true;
    if (calm() || !sheet.current) return then();
    /* Fargen rundt siden lysner sammen med plakaten, ikke etterpå. */
    if (!stayDim) document.documentElement.dataset.ticket = "leaving";
    printing.current?.leave(OUT_MS);
    slide(sheet.current, false, stayDim);
    after.current = setTimeout(then, OUT_MS);
  }, []);

  return { sheet, leave, settled };
}
