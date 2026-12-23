import { faceSheet, type FaceKey } from "../lib/faces";

const asked = new Set<FaceKey>();

/** Henter skriftene navnene står i, etter at navnene er på arket. Ingenting venter på dem: til
    de er her, står navnet i en smal skrift telefonen har. */
export function loadFaces(keys: Iterable<FaceKey>) {
  for (const key of keys) {
    const href = faceSheet(key);
    if (href == null || asked.has(key)) continue;
    asked.add(key);
    const link = document.createElement("link");
    link.rel = "stylesheet";
    /* print: hentes ved siden av, uten å holde igjen siden. */
    link.media = "print";
    link.href = href;
    link.onload = () => {
      link.media = "all";
    };
    document.head.append(link);
  }
}
