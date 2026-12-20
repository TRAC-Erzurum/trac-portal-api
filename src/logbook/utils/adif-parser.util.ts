export interface AdifRecord {
  /** 1-based record index within the file. */
  index: number;
  fields: Record<string, string>;
}

/**
 * Parses an ADIF text body into records.
 * - An optional header ends at <EOH>.
 * - Records end at <EOR>.
 * - Fields are <NAME:LENGTH[:TYPE]>value; names are case-insensitive and
 *   values are read by LENGTH, not by delimiter (values may contain '<').
 */
export function parseAdif(text: string): AdifRecord[] {
  const body = (text ?? '').replace(/\r\n/g, '\n');
  const eoh = body.search(/<EOH>/i);
  const data = eoh >= 0 ? body.slice(eoh + '<EOH>'.length) : body;

  const records: AdifRecord[] = [];
  let index = 0;
  for (const part of data.split(/<EOR>/i)) {
    const fields = parseAdifRecord(part);
    if (Object.keys(fields).length > 0) {
      index += 1;
      records.push({ index, fields });
    }
  }
  return records;
}

function parseAdifRecord(record: string): Record<string, string> {
  const fields: Record<string, string> = {};
  let i = 0;
  while (i < record.length) {
    if (record[i] !== '<') {
      i += 1;
      continue;
    }
    const close = record.indexOf('>', i);
    if (close === -1) break;
    const tag = record.slice(i + 1, close);
    const [name, lengthStr] = tag.split(':');
    const length = Number.parseInt(lengthStr ?? '', 10);
    if (!name || !Number.isFinite(length) || length < 0) {
      i = close + 1;
      continue;
    }
    const value = record.slice(close + 1, close + 1 + length);
    fields[name.trim().toUpperCase()] = value;
    i = close + 1 + length;
  }
  return fields;
}

/**
 * Parses an ADIF file buffer. ADIF counts field lengths in bytes, so the
 * buffer is parsed as latin1 (one char per byte) and each value is then
 * decoded as UTF-8.
 */
export function parseAdifBuffer(buffer: Buffer): AdifRecord[] {
  return parseAdif(buffer.toString('latin1')).map((record) => ({
    index: record.index,
    fields: Object.fromEntries(
      Object.entries(record.fields).map(([k, v]) => [
        k,
        Buffer.from(v, 'latin1').toString('utf8'),
      ]),
    ),
  }));
}

/**
 * Maps an ADIF QSO_DATE (YYYYMMDD) + TIME_ON (HHMM or HHMMSS) to a UTC Date.
 * Returns null when the fields are missing or malformed.
 */
export function adifDateTimeToUtc(
  dateStr: string | undefined,
  timeStr: string | undefined,
): Date | null {
  const d = (dateStr ?? '').trim();
  const t = (timeStr ?? '').trim();
  if (!/^\d{8}$/.test(d)) return null;
  if (!/^\d{4}$/.test(t) && !/^\d{6}$/.test(t)) return null;

  const year = Number.parseInt(d.slice(0, 4), 10);
  const month = Number.parseInt(d.slice(4, 6), 10) - 1;
  const day = Number.parseInt(d.slice(6, 8), 10);
  const hour = Number.parseInt(t.slice(0, 2), 10);
  const minute = Number.parseInt(t.slice(2, 4), 10);
  const second = t.length === 6 ? Number.parseInt(t.slice(4, 6), 10) : 0;

  const date = new Date(Date.UTC(year, month, day, hour, minute, second));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month ||
    date.getUTCDate() !== day ||
    date.getUTCHours() !== hour ||
    date.getUTCMinutes() !== minute ||
    date.getUTCSeconds() !== second
  ) {
    return null;
  }
  return date;
}
