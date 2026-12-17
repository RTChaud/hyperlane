export interface Point {
  x: number;
  y: number;
}

/** Exact Euclidean distance (never rounded for calculations). */
export function distance(a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/** Turns needed to travel a distance: max(1, ceil(distance / speed)). */
export function travelTime(dist: number, speed: number): number {
  // Guard against floating point noise such as 4.000000000001 / 2.
  const raw = dist / speed;
  const rounded = Math.round(raw);
  const turns = Math.abs(raw - rounded) < 1e-9 ? rounded : Math.ceil(raw);
  return Math.max(1, turns);
}

export function travelTimeBetween(a: Point, b: Point, speed: number): number {
  return travelTime(distance(a, b), speed);
}

/** Display helper: two decimal places. */
export function formatDistance(dist: number): string {
  return dist.toFixed(2);
}
