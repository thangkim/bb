import { describe, expect, it } from "vitest";
import { IDENTITY_ZOOM, zoomCentered, zoomStep } from "./zoomable-image.js";

describe("zoomCentered", () => {
  it("zooms in without moving the image away from center", () => {
    expect(zoomCentered(IDENTITY_ZOOM, 2)).toEqual({ scale: 2, x: 0, y: 0 });
  });

  it("keeps the pan while zoomed in", () => {
    expect(zoomCentered({ scale: 2, x: -40, y: 10 }, 3)).toEqual({
      scale: 3,
      x: -40,
      y: 10,
    });
  });

  it("snaps to fit and clears the pan near 1x", () => {
    expect(zoomCentered({ scale: 3, x: -200, y: -90 }, 1.01)).toEqual(
      IDENTITY_ZOOM,
    );
  });

  it("centers the image when zoomed out and stops at 50%", () => {
    expect(zoomCentered({ scale: 2, x: -40, y: 10 }, 0.1)).toEqual({
      scale: 0.5,
      x: 0,
      y: 0,
    });
  });

  it("caps the zoom at 8x", () => {
    expect(zoomCentered(IDENTITY_ZOOM, 50).scale).toBe(8);
  });

  it("changes the current size by 20% per click and stops at 50% and 8x", () => {
    expect(zoomStep(IDENTITY_ZOOM, "in").scale).toBeCloseTo(1.2);
    expect(zoomStep({ scale: 2, x: 0, y: 0 }, "in").scale).toBeCloseTo(2.4);
    expect(zoomStep({ scale: 2.4, x: 0, y: 0 }, "out").scale).toBeCloseTo(2);
    expect(zoomStep({ scale: 1.2, x: 0, y: 0 }, "out")).toEqual(IDENTITY_ZOOM);
    expect(zoomStep(IDENTITY_ZOOM, "out").scale).toBeCloseTo(1 / 1.2);
    expect(zoomStep({ scale: 0.55, x: 0, y: 0 }, "out").scale).toBe(0.5);
    expect(zoomStep({ scale: 7, x: 0, y: 0 }, "in").scale).toBe(8);
  });
});
