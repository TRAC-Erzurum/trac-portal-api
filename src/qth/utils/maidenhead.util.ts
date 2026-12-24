/**
 * WGS84 → Maidenhead locator. The arithmetic mirrors `WGS84ToMaidenhead` in
 * trac-portal-ui (`src/lib/maidenhead.ts`), so both give the same locator for
 * the same point. Callers validate the range.
 */
export function toMaidenhead(lat: number, lng: number, precision = 6): string {
  let latN = lat + 90;
  let lngN = lng + 180;
  const out: string[] = [];
  const letter = (index: number) => String.fromCharCode(65 + index);

  if (precision >= 2) {
    out.push(letter(Math.floor(lngN / 20)), letter(Math.floor(latN / 10)));
    lngN = lngN % 20;
    latN = latN % 10;
  }
  if (precision >= 4) {
    out.push(String(Math.floor(lngN / 2)), String(Math.floor(latN / 1)));
    lngN = lngN % 2;
    latN = latN % 1;
  }
  if (precision >= 6) {
    const lngMin = lngN * 60;
    const latMin = latN * 60;
    out.push(letter(Math.floor(lngMin / 5)), letter(Math.floor(latMin / 2.5)));
    lngN = (lngMin % 5) / 60;
    latN = (latMin % 2.5) / 60;
  }
  if (precision >= 8) {
    const lngSec = lngN * 60 * 60;
    const latSec = latN * 60 * 60;
    out.push(String(Math.floor(lngSec / 30)), String(Math.floor(latSec / 15)));
    lngN = (lngSec % 30) / 3600;
    latN = (latSec % 15) / 3600;
  }
  if (precision >= 10) {
    out.push(
      letter(Math.floor((lngN * 3600) / 1.25)),
      letter(Math.floor((latN * 3600) / 0.625)),
    );
  }
  return out.join('').toUpperCase();
}

export interface Point {
  lat: number;
  lng: number;
}

/** Centre of a 4- or 6-character locator (longer ones are cut); null if invalid. */
export function maidenheadCentre(
  locator: string | null | undefined,
): Point | null {
  const match = /^([A-R]{2})(\d{2})([A-X]{2})?/.exec(
    (locator ?? '').trim().toUpperCase(),
  );
  if (!match) return null;
  const [, field, square, sub] = match;
  const index = (text: string, i: number) => text.charCodeAt(i) - 65;
  let lng = index(field, 0) * 20 - 180 + Number(square[0]) * 2;
  let lat = index(field, 1) * 10 - 90 + Number(square[1]);
  if (!sub) return { lat: lat + 0.5, lng: lng + 1 };
  lng += (index(sub, 0) * 5) / 60 + 2.5 / 60;
  lat += (index(sub, 1) * 2.5) / 60 + 1.25 / 60;
  return { lat, lng };
}

/** Great-circle distance in kilometres. */
export function distanceKm(a: Point, b: Point): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) *
      Math.cos(rad(b.lat)) *
      Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
