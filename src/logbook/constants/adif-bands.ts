/** ADIF 3.1.4 Band enumeration with lower/upper MHz limits. */
export interface AdifBand {
  band: string;
  lowerMhz: number;
  upperMhz: number;
}

export const ADIF_BANDS: AdifBand[] = [
  { band: '2190m', lowerMhz: 0.1357, upperMhz: 0.1378 },
  { band: '630m', lowerMhz: 0.472, upperMhz: 0.479 },
  { band: '560m', lowerMhz: 0.501, upperMhz: 0.504 },
  { band: '160m', lowerMhz: 1.8, upperMhz: 2.0 },
  { band: '80m', lowerMhz: 3.5, upperMhz: 4.0 },
  { band: '60m', lowerMhz: 5.102, upperMhz: 5.4065 },
  { band: '40m', lowerMhz: 7.0, upperMhz: 7.3 },
  { band: '30m', lowerMhz: 10.1, upperMhz: 10.15 },
  { band: '20m', lowerMhz: 14.0, upperMhz: 14.35 },
  { band: '17m', lowerMhz: 18.068, upperMhz: 18.168 },
  { band: '15m', lowerMhz: 21.0, upperMhz: 21.45 },
  { band: '12m', lowerMhz: 24.89, upperMhz: 24.99 },
  { band: '10m', lowerMhz: 28.0, upperMhz: 29.7 },
  { band: '8m', lowerMhz: 40, upperMhz: 45 },
  { band: '6m', lowerMhz: 50, upperMhz: 54 },
  { band: '5m', lowerMhz: 54.000001, upperMhz: 69.9 },
  { band: '4m', lowerMhz: 70, upperMhz: 71 },
  { band: '2m', lowerMhz: 144, upperMhz: 148 },
  { band: '1.25m', lowerMhz: 222, upperMhz: 225 },
  { band: '70cm', lowerMhz: 420, upperMhz: 450 },
  { band: '33cm', lowerMhz: 902, upperMhz: 928 },
  { band: '23cm', lowerMhz: 1240, upperMhz: 1300 },
  { band: '13cm', lowerMhz: 2300, upperMhz: 2450 },
  { band: '9cm', lowerMhz: 3300, upperMhz: 3500 },
  { band: '6cm', lowerMhz: 5650, upperMhz: 5925 },
  { band: '3cm', lowerMhz: 10000, upperMhz: 10500 },
  { band: '1.25cm', lowerMhz: 24000, upperMhz: 24250 },
  { band: '6mm', lowerMhz: 47000, upperMhz: 47200 },
  { band: '4mm', lowerMhz: 75500, upperMhz: 81000 },
  { band: '2.5mm', lowerMhz: 119980, upperMhz: 120020 },
  { band: '2mm', lowerMhz: 134000, upperMhz: 149000 },
  { band: '1mm', lowerMhz: 241000, upperMhz: 250000 },
];

const BAND_BY_NAME = new Map(ADIF_BANDS.map((b) => [b.band, b]));

/** Returns the ADIF band name for a frequency in MHz, or null when none matches. */
export function bandFromFrequency(mhz: number): string | null {
  if (!Number.isFinite(mhz) || mhz <= 0) return null;
  const found = ADIF_BANDS.find((b) => mhz >= b.lowerMhz && mhz <= b.upperMhz);
  return found ? found.band : null;
}

/** Whether the given value is a known ADIF band (case-insensitive, no trim). */
export function isValidBand(band: string): boolean {
  return BAND_BY_NAME.has((band ?? '').toLowerCase());
}
