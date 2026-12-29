// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { MAX_CANVAS_PIXELS, clampZoom, getCanvasScale } from './pdfViewerSizing';

describe('PDF viewer sizing', () => {
  it('clamps zoom to the readable range', () => {
    expect(clampZoom(0.1)).toBe(0.5);
    expect(clampZoom(1.25)).toBe(1.25);
    expect(clampZoom(8)).toBe(2);
  });

  it('caps backing store scale to the canvas pixel budget', () => {
    const scale = getCanvasScale(5000, 5000, 1, 2);
    expect(5000 * 5000 * scale * scale).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
  });

  it('keeps normal pages sharp with a bounded device pixel ratio', () => {
    expect(getCanvasScale(800, 1000, 1, 3)).toBe(2);
  });
});
