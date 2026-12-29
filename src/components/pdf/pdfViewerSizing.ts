export const MAX_CANVAS_PIXELS = 16_000_000;
export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 2;

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

export function getCanvasScale(pageWidth: number, pageHeight: number, requestedScale: number, devicePixelRatio: number): number {
  const scale = requestedScale * Math.min(Math.max(devicePixelRatio, 1), 2);
  const pixelLimitScale = Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, pageWidth * pageHeight));
  return Math.min(scale, pixelLimitScale);
}
