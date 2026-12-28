/**
 * Sending device identification with the APRS device identification database
 * (`assets/aprs/tocalls.dense.json`, CC BY-SA 2.0, aprsfoundation.org).
 */
import { readFileSync } from 'fs';
import { join } from 'path';

export interface AprsSendingDevice {
  class: string | null;
  vendor: string | null;
  model: string | null;
}

interface Entry {
  class?: string;
  vendor?: string;
  model?: string;
  prefix?: string;
  suffix?: string;
}

interface Database {
  tocalls: Record<string, Entry>;
  mice: Record<string, Entry>;
  micelegacy: Record<string, Entry>;
}

interface Wildcard {
  pattern: RegExp;
  literals: number;
  length: number;
  entry: Entry;
}

interface Lookup {
  exact: Map<string, Entry>;
  wildcards: Wildcard[];
  mice: [string, Entry][];
  legacy: Entry[];
}

let lookup: Lookup | null = null;

function load(): Lookup {
  if (lookup) return lookup;
  const data = JSON.parse(
    readFileSync(
      join(__dirname, '..', '..', 'assets', 'aprs', 'tocalls.dense.json'),
      'utf8',
    ),
  ) as Database;

  const exact = new Map<string, Entry>();
  const wildcards: Wildcard[] = [];
  for (const [key, entry] of Object.entries(data.tocalls)) {
    // `?` is any character, `*` any run of them, `n` a digit.
    if (!/[?*n]/.test(key)) {
      exact.set(key, entry);
      continue;
    }
    const source = key.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    wildcards.push({
      pattern: new RegExp(
        `^${source.replace(/\?/g, '.').replace(/\*/g, '.*').replace(/n/g, '\\d')}$`,
      ),
      literals: key.replace(/[?*n]/g, '').length,
      length: key.length,
      entry,
    });
  }
  wildcards.sort((a, b) => b.literals - a.literals || b.length - a.length);

  const affix = (e: Entry) => (e.prefix ?? '').length + (e.suffix ?? '').length;
  lookup = {
    exact,
    wildcards,
    mice: Object.entries(data.mice).sort(([a], [b]) => b.length - a.length),
    legacy: Object.values(data.micelegacy).sort((a, b) => affix(b) - affix(a)),
  };
  return lookup;
}

function toDevice(entry: Entry): AprsSendingDevice {
  return {
    class: entry.class ?? null,
    vendor: entry.vendor ?? null,
    model: entry.model ?? null,
  };
}

/** Non Mic-E packets: the destination call names the device. */
export function deviceByTocall(tocall: string): AprsSendingDevice | null {
  const { exact, wildcards } = load();
  const entry =
    exact.get(tocall) ??
    wildcards.find(({ pattern }) => pattern.test(tocall))?.entry;
  return entry ? toDevice(entry) : null;
}

/**
 * Mic-E packets: the device is marked in the comment. `rawComment` is the
 * untrimmed comment; `prefix` and `suffix` are the marks to cut from it.
 */
export function deviceByMicE(rawComment: string): {
  device: AprsSendingDevice;
  prefix: string;
  suffix: string;
} | null {
  const { mice, legacy } = load();

  const old = legacy.find(
    (e) =>
      rawComment.startsWith(e.prefix ?? '') &&
      rawComment.endsWith(e.suffix ?? ''),
  );
  if (old) {
    return {
      device: toDevice(old),
      prefix: old.prefix ?? '',
      suffix: old.suffix ?? '',
    };
  }

  const first = rawComment[0];
  if (first !== '`' && first !== "'") return null;
  const found = mice.find(([suffix]) => rawComment.endsWith(suffix));
  return found
    ? { device: toDevice(found[1]), prefix: first, suffix: found[0] }
    : null;
}
