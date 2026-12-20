import { ADIF_MODES, SUBMODE_TO_PARENT } from '../constants/adif-modes';

export interface NormalizedMode {
  mode: string;
  submode: string | null;
}

/**
 * Normalizes a mode (and optional submode) to its mode group.
 * - A canonical ADIF mode returns as-is (with a validated submode).
 * - A known submode, deprecated (import-only) mode, or non-standard value
 *   (DMR, USB, LSB, FT4, PSK31, C4FM, DSTAR, ...) maps to its parent mode
 *   plus that value as the submode.
 * - Anything else is invalid (returns null).
 */
export function normalizeMode(
  rawMode: string,
  rawSubmode?: string | null,
): NormalizedMode | null {
  const mode = (rawMode ?? '').trim().toUpperCase();
  if (!mode) return null;

  if (ADIF_MODES[mode] !== undefined) {
    let submode: string | null = null;
    if (rawSubmode != null && rawSubmode.trim() !== '') {
      const s = rawSubmode.trim().toUpperCase();
      if (!ADIF_MODES[mode].includes(s)) return null;
      submode = s;
    }
    return { mode, submode };
  }

  const parent = SUBMODE_TO_PARENT[mode];
  if (parent) {
    return { mode: parent, submode: mode };
  }

  return null;
}
