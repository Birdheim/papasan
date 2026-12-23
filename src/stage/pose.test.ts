import { describe, expect, it } from "vitest";
import { pose, walkFrames, type Room } from "./pose";

const phone: Room = { width: 390, height: 844, top: 12, foot: 146, sheet: 566, wall: 730, phone: true };

describe("veggen på avstand", () => {
  it("arket er mindre enn når han står foran det, og slutter over knappen", () => {
    for (const height of [568, 664, 740, 844, 932]) {
      const room = { ...phone, height };
      const { scale, y } = pose(room);
      expect(scale).toBeLessThan(0.9);
      expect(scale).toBeGreaterThanOrEqual(0.5);
      expect(room.top + y + room.sheet * scale).toBeLessThanOrEqual(height - room.foot);
      expect(y).toBeGreaterThan(0);
    }
  });

  it("bildene dekker hele bredden", () => {
    for (const width of [320, 390, 430, 640]) {
      expect(pose({ ...phone, width }).scale * phone.wall).toBeGreaterThanOrEqual(width);
    }
    const wide = { ...phone, width: 1280, height: 800, top: 40, wall: 1520, phone: false };
    expect(pose(wide).scale * 1520).toBeGreaterThanOrEqual(1280);
  });

  it("i et lavt vindu er det bare arket som blir mindre", () => {
    const low = pose({ ...phone, width: 844, height: 390, wall: 1520, phone: false });
    expect(low.shrink).toBeLessThan(1);
    expect(pose(phone).shrink).toBe(1);
  });
});

describe("gangen", () => {
  it("begynner på avstand og slutter foran arket", () => {
    const frames = walkFrames({ scale: 0.66, y: 85 });
    expect(frames[0]).toEqual({ offset: 0, transform: "translateY(85.00px) scale(0.6600)" });
    expect(frames.at(-1)).toEqual({ offset: 1, transform: "translateY(0.00px) scale(1.0000)" });
  });
});
