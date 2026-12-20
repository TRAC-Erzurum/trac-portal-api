import {
  parseAdif,
  parseAdifBuffer,
  adifDateTimeToUtc,
} from './adif-parser.util';
import { normalizeMode } from './mode.util';

describe('parseAdifBuffer', () => {
  it('counts field lengths in bytes for UTF-8 values', () => {
    const buf = Buffer.from('<COMMENT:4>çay<BAND:2>2m<EOR>', 'utf8');
    const [rec] = parseAdifBuffer(buf);
    expect(rec.fields).toEqual({ COMMENT: 'çay', BAND: '2m' });
  });
});

describe('parseAdif', () => {
  it('parses records and fields by length with 1-based indexes', () => {
    const text =
      '<CALL:6>TA1ABC<QSO_DATE:8>20261217<EOR><CALL:5>TA2BC<QSO_DATE:8>20261218<EOR>';
    const records = parseAdif(text);
    expect(records).toHaveLength(2);
    expect(records[0]).toEqual({
      index: 1,
      fields: { CALL: 'TA1ABC', QSO_DATE: '20261217' },
    });
    expect(records[1].index).toBe(2);
  });

  it('ignores the header before <EOH>', () => {
    const records = parseAdif('ADIF header comment\n<EOH><CALL:6>TA1ABC<EOR>');
    expect(records).toHaveLength(1);
    expect(records[0].fields.CALL).toBe('TA1ABC');
  });

  it('reads values that contain < by length, not delimiter', () => {
    const records = parseAdif('<COMMENT:5>a<b<c<EOR>');
    expect(records[0].fields.COMMENT).toBe('a<b<c');
  });

  it('uppercases field names and ignores the :TYPE suffix', () => {
    const records = parseAdif('<call:6:S>TA1ABC<EOR>');
    expect(records[0].fields.CALL).toBe('TA1ABC');
  });
});

describe('adifDateTimeToUtc', () => {
  it('maps YYYYMMDD + HHMM to a UTC date', () => {
    const d = adifDateTimeToUtc('20261217', '2030');
    expect(d).not.toBeNull();
    expect(d.toISOString()).toBe('2026-12-17T20:30:00.000Z');
  });

  it('accepts HHMMSS with seconds', () => {
    const d = adifDateTimeToUtc('20261217', '203045');
    expect(d.getUTCSeconds()).toBe(45);
  });

  it('rejects malformed or missing fields', () => {
    expect(adifDateTimeToUtc('2026', '2030')).toBeNull();
    expect(adifDateTimeToUtc('20261217', 'bad')).toBeNull();
    expect(adifDateTimeToUtc(undefined, '2030')).toBeNull();
  });
});

describe('normalizeMode', () => {
  it('keeps canonical modes and uppercases', () => {
    expect(normalizeMode('SSB')).toEqual({ mode: 'SSB', submode: null });
    expect(normalizeMode('ft8')).toEqual({ mode: 'FT8', submode: null });
  });

  it('maps submodes and deprecated/non-standard modes to their parent', () => {
    expect(normalizeMode('FT4')).toEqual({ mode: 'MFSK', submode: 'FT4' });
    expect(normalizeMode('PSK31')).toEqual({ mode: 'PSK', submode: 'PSK31' });
    expect(normalizeMode('C4FM')).toEqual({
      mode: 'DIGITALVOICE',
      submode: 'C4FM',
    });
    expect(normalizeMode('DSTAR')).toEqual({
      mode: 'DIGITALVOICE',
      submode: 'DSTAR',
    });
    expect(normalizeMode('DMR')).toEqual({
      mode: 'DIGITALVOICE',
      submode: 'DMR',
    });
    expect(normalizeMode('USB')).toEqual({ mode: 'SSB', submode: 'USB' });
    expect(normalizeMode('LSB')).toEqual({ mode: 'SSB', submode: 'LSB' });
  });

  it('validates the submode against the mode', () => {
    expect(normalizeMode('SSB', 'USB')).toEqual({
      mode: 'SSB',
      submode: 'USB',
    });
    expect(normalizeMode('SSB', 'BOGUS')).toBeNull();
  });

  it('rejects unknown modes', () => {
    expect(normalizeMode('NOTAMODE')).toBeNull();
    expect(normalizeMode('')).toBeNull();
  });
});
