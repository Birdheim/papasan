import laptop0 from "../assets/wall/laptop-0.webp";
import laptop1 from "../assets/wall/laptop-1.webp";
import phone0 from "../assets/wall/phone-0.webp";
import phone1 from "../assets/wall/phone-1.webp";
import phone2 from "../assets/wall/phone-2.webp";
import phone3 from "../assets/wall/phone-3.webp";

/* Veggen: bilder som er laget på forhånd, lagt i en boks uten størrelse der 0,0 er arkets øvre
   midtpunkt. Bare de som er på skjermen, hentes først. Et bilde vises når det er dekodet, og
   teksten venter aldri på noe av det. */

type Tile = { src: string; x: number; y: number; w: number; h: number };

const TILES = {
  phone: [
    { src: phone0, x: -365, y: -420, w: 730, h: 402 },
    { src: phone1, x: -365, y: -20, w: 730, h: 900 },
    { src: phone2, x: -365, y: 878, w: 730, h: 408 },
    { src: phone3, x: -365, y: 1284, w: 730, h: 616 },
  ],
  laptop: [
    { src: laptop0, x: -760, y: -260, w: 1520, h: 882 },
    { src: laptop1, x: -760, y: 620, w: 1520, h: 880 },
  ],
} satisfies Record<string, Tile[]>;

export type WallView = keyof typeof TILES;

export const WALL_WIDTH: Record<WallView, number> = { phone: 730, laptop: 1520 };

export function wallView(): WallView {
  return window.innerWidth <= 640 ? "phone" : "laptop";
}

export type Wall = {
  /** Henter det av veggen som er mellom a og b (veggens egne mål). together: vises i samme
      bilde. Svaret er om det er noe vegg å se. */
  load: (a: number, b: number, together: boolean) => Promise<boolean>;
  clear: () => void;
};

export function createWall(box: HTMLElement): Wall {
  let view: WallView | null = null;
  let shown = new Map<Tile, HTMLImageElement>();

  const clear = () => {
    for (const img of shown.values()) img.remove();
    shown = new Map();
    view = null;
  };

  const load: Wall["load"] = async (a, b, together) => {
    if (view !== wallView()) {
      clear();
      view = wallView();
    }
    const mine = shown;
    const jobs = TILES[view].flatMap((tile) => {
      if (tile.y >= b || tile.y + tile.h <= a || mine.has(tile)) return [];
      const img = new Image(tile.w, tile.h);
      img.alt = "";
      /* sync: når bildet først er vist, skal det være med i hvert bilde nettleseren tegner. */
      img.decoding = "sync";
      Object.assign(img.style, { left: `${tile.x}px`, top: `${tile.y}px`, width: `${tile.w}px`, height: `${tile.h}px` });
      img.src = tile.src;
      mine.set(tile, img);
      box.append(img);
      return [
        img.decode().then(
          () => {
            if (!together) img.classList.add("in");
            return img;
          },
          () => {
            /* Kom det ikke, prøves det igjen neste gang det trengs. */
            img.remove();
            mine.delete(tile);
            return null;
          },
        ),
      ];
    });
    for (const img of await Promise.all(jobs)) img?.classList.add("in");
    return [...shown.values()].some((img) => img.classList.contains("in"));
  };

  return { load, clear };
}
