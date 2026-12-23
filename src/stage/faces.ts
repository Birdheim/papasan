import { useEffect, useState } from "react";
import { faceOf, faceSheet, faceFont, isHired, type FaceKey } from "../lib/faces";
import type { TourMonth } from "../types";

/* Skriftene navnene står i. De hentes med en gang siden åpnes, mens den finner ut hvem det er, og
   navnene venter på dem: et navn som først står i én skrift og så i en annen, hopper. Kommer de
   ikke, står navnene i en smal skrift telefonen har. */

const PATIENCE_MS = 1500;

/** Skriftene det er spurt om, og når hver av dem er her (eller aldri kommer). */
const asked = new Map<FaceKey, Promise<unknown>>();

export function loadFaces(keys: Iterable<FaceKey>) {
  const fresh = [...new Set(keys)].filter(isHired).filter((key) => !asked.has(key));
  if (fresh.length === 0) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  /* print: hentes ved siden av, uten å holde igjen siden. */
  link.media = "print";
  link.href = faceSheet(fresh);
  const there = new Promise<void>((resolve) => {
    link.onload = () => {
      link.media = "all";
      setTimeout(resolve);
    };
    link.onerror = () => resolve();
  });
  for (const key of fresh) asked.set(key, there.then(() => document.fonts.load(faceFont(key))).catch(() => {}));
  document.head.append(link);
}

/** Husets skrift, som index.html henter. Januar og desember står i den, og alle datoene. */
let house: Promise<unknown> | undefined;

async function fetchHouse() {
  const link = document.querySelector<HTMLLinkElement>('link[href*="family=Anton"]');
  /* Arket med skriftene er her når media er satt om (se index.html). */
  if (link && link.media !== "all") {
    await new Promise<void>((resolve) => {
      link.addEventListener("load", () => setTimeout(resolve), { once: true });
      link.addEventListener("error", () => resolve(), { once: true });
    });
  }
  await document.fonts.load("400 20px Anton").catch(() => {});
}

/** Ferdig når skriftene er her, eller når det ikke er verdt å vente lenger. */
export function facesReady(keys: readonly FaceKey[]): Promise<unknown> {
  loadFaces(keys);
  const patience = new Promise((resolve) => setTimeout(resolve, PATIENCE_MS));
  return Promise.race([Promise.all([(house ??= fetchHouse()), ...keys.map((key) => asked.get(key))]), patience]);
}

/** Månedene, når skriftene navnene deres står i, er her. Null til da. */
export function useSetMonths(months: TourMonth[] | null): TourMonth[] | null {
  const [ready, setReady] = useState(false);
  const none = months == null;
  if (none && ready) setReady(false);
  useEffect(() => {
    if (months == null) return;
    let wanted = true;
    const keys = months.flatMap(({ n, challenge }) => (challenge ? [faceOf(n, challenge.typeface)] : []));
    void facesReady(keys).then(() => wanted && setReady(true));
    return () => {
      wanted = false;
    };
    /* Bare første gang månedene er der. Hentes de på nytt, står navnene alt på arket. */
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [none]);
  return ready ? months : null;
}
