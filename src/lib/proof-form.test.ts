import { describe, expect, it } from "vitest";
import { FILES_MAX } from "./proof-files";
import {
  TEXT_MAX,
  canAdd,
  canDeliver,
  emptyForm,
  formReducer,
  isGuarded,
  isUploading,
  shownPercent,
  shownRefusals,
  type FormAction,
  type FormFile,
  type FormState,
} from "./proof-form";

type State = FormState<FormFile>;

const a: FormFile = { id: "a", size: 400 };
const b: FormFile = { id: "b", size: 600 };

/** Kjører hendelsene etter hverandre fra et tomt skjema, eller fra from. */
function after(actions: FormAction<FormFile>[], from: State = emptyForm()): State {
  return actions.reduce<State>(formReducer, from);
}

const picked = (...files: FormFile[]): FormAction<FormFile> => ({ type: "picked", files, refused: [] });
const filled = (): State => after([picked(a, b), { type: "text", text: "Tekst" }, { type: "shared", shared: false }]);
const sending = (): State => after([{ type: "send" }], filled());

describe("skjemaet fra start", () => {
  it("er tomt, med HELE FAMMEN valgt", () => {
    const state = emptyForm<FormFile>();
    expect(state.files).toEqual([]);
    expect(state.text).toBe("");
    expect(state.shared).toBe(true);
    expect(state.refused).toEqual([]);
    expect(state.phase).toBe("form");
    expect(state.noContact).toBe(false);
  });

  it("kan ikke leveres før minst én fil er valgt", () => {
    expect(canDeliver(emptyForm())).toBe(false);
    expect(canDeliver(after([{ type: "text", text: "Tekst" }]))).toBe(false);
    expect(canDeliver(after([picked(a)]))).toBe(true);
  });

  it("send uten filer gjør ingenting", () => {
    const state = emptyForm<FormFile>();
    expect(formReducer(state, { type: "send" })).toBe(state);
  });
});

describe("filene", () => {
  it("legges til etter dem som alt er valgt", () => {
    expect(after([picked(a), picked(b)]).files).toEqual([a, b]);
  });

  it("kan tas bort én og én, og da kan skjemaet ikke leveres når den siste er borte", () => {
    const one = after([picked(a, b), { type: "removed", id: "a" }]);
    expect(one.files).toEqual([b]);
    const none = formReducer(one, { type: "removed", id: "b" });
    expect(none.files).toEqual([]);
    expect(canDeliver(none)).toBe(false);
  });

  it("å ta bort en fil som ikke er der, endrer ingenting", () => {
    const state = after([picked(a)]);
    expect(formReducer(state, { type: "removed", id: "finnes-ikke" })).toBe(state);
  });

  it("grunnene fra det siste valget står, og byttes ved neste valg", () => {
    const refused = after([{ type: "picked", files: [a], refused: ["type", "size"] }]);
    expect(refused.files).toEqual([a]);
    expect(refused.refused).toEqual(["type", "size"]);
    expect(formReducer(refused, picked(b)).refused).toEqual([]);
    expect(formReducer(refused, { type: "picked", files: [], refused: ["size"] }).refused).toEqual(["size"]);
  });

  it("hvert valg telles, så samme linje kan sies på nytt", () => {
    const once = after([{ type: "picked", files: [], refused: ["type"] }]);
    const twice = formReducer(once, { type: "picked", files: [], refused: ["type"] });
    expect(twice.refused).toEqual(once.refused);
    expect(twice.picks).toBe(once.picks + 1);
  });

  it("linjene står for det han valgte mens billetten var oppe", () => {
    const opened = emptyForm<FormFile>();
    const state = formReducer(opened, { type: "picked", files: [a], refused: ["type", "size"] });
    expect(shownRefusals(state, opened.picks)).toEqual(["type", "size"]);
    expect(shownRefusals(opened, opened.picks)).toEqual([]);
  });

  it("åpnes billetten igjen senere, står ikke linjene fra forrige gang, men filene gjør det", () => {
    const left = after([{ type: "picked", files: [a], refused: ["type"] }]);
    expect(left.files).toEqual([a]);
    expect(shownRefusals(left, left.picks)).toEqual([]);
    /* Velger han på nytt, står linja for det nye valget. */
    const again = formReducer(left, { type: "picked", files: [], refused: ["size"] });
    expect(shownRefusals(again, left.picks)).toEqual(["size"]);
  });

  it("tar aldri flere enn tjue", () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ id: `f${i}`, size: 1 }));
    const full = after([picked(...many)]);
    expect(full.files).toHaveLength(FILES_MAX);
    expect(full.files.map((file) => file.id)).toEqual(many.slice(0, 20).map((file) => file.id));
    expect(canAdd(full)).toBe(false);
    expect(canDeliver(full)).toBe(true);
    expect(formReducer(full, picked(a)).files).toHaveLength(FILES_MAX);
    const room = formReducer(full, { type: "removed", id: "f0" });
    expect(canAdd(room)).toBe(true);
  });
});

describe("teksten og valget", () => {
  it("teksten er valgfri og holdes innenfor 2000 tegn", () => {
    expect(TEXT_MAX).toBe(2000);
    expect(after([{ type: "text", text: "x".repeat(2000) }]).text).toHaveLength(2000);
    expect(after([{ type: "text", text: "x".repeat(2500) }]).text).toHaveLength(2000);
    expect(after([{ type: "text", text: "Tekst\nmed linjeskift" }]).text).toBe("Tekst\nmed linjeskift");
  });

  it("valget kan byttes fram og tilbake", () => {
    const alone = after([{ type: "shared", shared: false }]);
    expect(alone.shared).toBe(false);
    expect(formReducer(alone, { type: "shared", shared: true }).shared).toBe(true);
  });
});

describe("levering", () => {
  it("send bytter til opplasting, med summen av filene som mål", () => {
    const state = sending();
    expect(state.phase).toBe("sending");
    expect(state.progress).toEqual({ sent: 0, total: 1000 });
    expect(isUploading(state)).toBe(true);
    expect(isGuarded(state)).toBe(true);
    expect(shownPercent(state)).toBe(0);
  });

  it("send tar bort linjene om filer som ikke slapp inn", () => {
    const state = after([{ type: "picked", files: [a], refused: ["size"] }, { type: "send" }]);
    expect(state.refused).toEqual([]);
  });

  it("framdriften følger det som er sendt", () => {
    const state = after([{ type: "progress", sent: 424, total: 1000 }], sending());
    expect(shownPercent(state)).toBe(42);
    expect(shownPercent(formReducer(state, { type: "progress", sent: 999, total: 1000 }))).toBe(99);
  });

  it("mens det lastes opp, kan ingenting i skjemaet endres og ingenting leveres en gang til", () => {
    const state = sending();
    const edits: FormAction<FormFile>[] = [
      picked({ id: "c", size: 1 }),
      { type: "removed", id: "a" },
      { type: "text", text: "Annet" },
      { type: "shared", shared: true },
      { type: "send" },
    ];
    for (const edit of edits) expect(formReducer(state, edit)).toBe(state);
    expect(canAdd(state)).toBe(false);
    expect(canDeliver(state)).toBe(false);
  });

  it("AVBRYT gir skjemaet tilbake med filene, teksten og valget", () => {
    const state = after([{ type: "progress", sent: 300, total: 1000 }, { type: "cancelled" }], sending());
    expect(state.phase).toBe("form");
    expect(state.files).toEqual([a, b]);
    expect(state.text).toBe("Tekst");
    expect(state.shared).toBe(false);
    expect(state.noContact).toBe(false);
    expect(isUploading(state)).toBe(false);
    expect(isGuarded(state)).toBe(false);
    expect(canDeliver(state)).toBe(true);
  });

  it("uten kontakt: skjemaet tilbake med alt, og linja om at vi ikke fikk kontakt", () => {
    const state = after([{ type: "failed" }], sending());
    expect(state.phase).toBe("form");
    expect(state.files).toEqual([a, b]);
    expect(state.text).toBe("Tekst");
    expect(state.shared).toBe(false);
    expect(state.noContact).toBe(true);
    expect(canDeliver(state)).toBe(true);
  });

  it("PRØV IGJEN starter leveringen på nytt, fra null", () => {
    const again = after([{ type: "progress", sent: 700, total: 1000 }, { type: "failed" }, { type: "send" }], sending());
    expect(again.phase).toBe("sending");
    expect(again.noContact).toBe(false);
    expect(again.progress).toEqual({ sent: 0, total: 1000 });
  });

  it("linja om kontakt blir borte når han endrer noe, og da står den aldri uten en fil å levere", () => {
    const failed = after([{ type: "failed" }], sending());
    expect(formReducer(failed, { type: "text", text: "Ny tekst" }).noContact).toBe(false);
    expect(formReducer(failed, { type: "shared", shared: true }).noContact).toBe(false);
    expect(formReducer(failed, picked({ id: "c", size: 1 })).noContact).toBe(false);
    const emptied = after([{ type: "removed", id: "a" }, { type: "removed", id: "b" }], failed);
    expect(emptied.noContact).toBe(false);
    expect(canDeliver(emptied)).toBe(false);
  });

  it("et valg der ingenting slapp inn, er ingen endring: linja om kontakt står", () => {
    const failed = after([{ type: "failed" }], sending());
    const state = formReducer(failed, { type: "picked", files: [], refused: ["type"] });
    expect(state.noContact).toBe(true);
    expect(state.refused).toEqual(["type"]);
  });

  it("nektet av serveren: skjemaet tilbake med alt, og linja først når turnéen har svart uten bevis", () => {
    const state = after([{ type: "refused" }], sending());
    expect(state.phase).toBe("form");
    expect(state.files).toEqual([a, b]);
    expect(state.noContact).toBe(false);
    expect(state.turnedAway).toBe(false);
    expect(formReducer(state, { type: "missing" }).turnedAway).toBe(true);
  });

  it("linja om at det ikke ble levert, blir borte når han endrer noe eller prøver igjen", () => {
    const away = after([{ type: "refused" }, { type: "missing" }], sending());
    const next: FormAction<FormFile>[] = [
      { type: "text", text: "Ny tekst" },
      { type: "shared", shared: true },
      { type: "removed", id: "a" },
      picked({ id: "c", size: 1 }),
      { type: "send" },
    ];
    for (const action of next) expect(formReducer(away, action).turnedAway, action.type).toBe(false);
    expect(formReducer(away, { type: "picked", files: [], refused: ["type"] }).turnedAway).toBe(true);
    /* Endrer han noe før turnéen har svart, kommer den ikke. */
    const edited = after([{ type: "refused" }, { type: "text", text: "Ny" }, { type: "missing" }], sending());
    expect(edited.turnedAway).toBe(false);
    for (const type of ["failed", "cancelled"] as const) {
      expect(after([{ type }, { type: "missing" }], sending()).turnedAway, type).toBe(false);
    }
    expect(after([{ type: "missing" }]).turnedAway).toBe(false);
  });

  it("levert: opplastingen står på 100 til turnéen er hentet på nytt", () => {
    const state = after([{ type: "progress", sent: 990, total: 1000 }, { type: "delivered" }], sending());
    expect(state.phase).toBe("done");
    expect(isUploading(state)).toBe(true);
    expect(shownPercent(state)).toBe(100);
  });

  it("levert med bare tomme filer står også på 100", () => {
    const state = after([picked({ id: "tom", size: 0 }), { type: "send" }, { type: "delivered" }]);
    expect(shownPercent(state)).toBe(100);
  });

  it("når beviset er skrevet, holdes ikke billetten lenger, og ingenting endrer skjemaet", () => {
    const state = after([{ type: "delivered" }], sending());
    expect(isGuarded(state)).toBe(false);
    expect(canDeliver(state)).toBe(false);
    expect(canAdd(state)).toBe(false);
    const late: FormAction<FormFile>[] = [
      { type: "cancelled" },
      { type: "failed" },
      { type: "refused" },
      { type: "progress", sent: 1, total: 1000 },
      { type: "send" },
      { type: "text", text: "Annet" },
      { type: "removed", id: "a" },
    ];
    for (const action of late) expect(formReducer(state, action)).toBe(state);
  });

  it("et sent svar fra en avbrutt opplasting rører ikke skjemaet", () => {
    const state = after([{ type: "cancelled" }], sending());
    const late: FormAction<FormFile>[] = [
      { type: "progress", sent: 900, total: 1000 },
      { type: "failed" },
      { type: "refused" },
      { type: "cancelled" },
      { type: "delivered" },
    ];
    for (const action of late) expect(formReducer(state, action)).toBe(state);
  });

  it("levert, men turnéen kom tilbake uten beviset: skjemaet tilbake med alt, uten noen linje", () => {
    const state = after([{ type: "progress", sent: 1000, total: 1000 }, { type: "delivered" }, { type: "missing" }], sending());
    expect(state.phase).toBe("form");
    expect(state.files).toEqual([a, b]);
    expect(state.text).toBe("Tekst");
    expect(state.shared).toBe(false);
    expect(state.noContact).toBe(false);
    expect(isUploading(state)).toBe(false);
    expect(canDeliver(state)).toBe(true);
  });

  it("at beviset mangler, betyr bare noe når det nettopp er levert", () => {
    const form = filled();
    expect(formReducer(form, { type: "missing" })).toBe(form);
    const going = sending();
    expect(formReducer(going, { type: "missing" })).toBe(going);
  });
});
