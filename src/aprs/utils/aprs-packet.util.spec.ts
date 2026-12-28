import { parseHeader, parsePosition } from './aprs-packet.util';

/** As read from the socket: one character per byte. */
const wire = (text: string) => Buffer.from(text, 'utf8').toString('latin1');

const parse = (line: string) => parsePosition(line, parseHeader(line));

describe('APRS packet parsing', () => {
  it('decodes an uncompressed position with a UTF-8 comment', () => {
    const fix = parse(
      wire('TA1ABC-9>APRS,qAR,TA2IG:!3954.00N/04116.00E>088/036Erzurum şube'),
    );
    expect(fix).toMatchObject({
      latitude: expect.closeTo(39.9, 4),
      longitude: expect.closeTo(41.2667, 4),
      courseDeg: 88,
      symbolTable: '/',
      symbolCode: '>',
      comment: 'Erzurum şube',
      gridSquare: 'LM09PV',
      tocall: 'APRS',
    });
  });

  it('decodes a compressed position', () => {
    const fix = parse('TA1ABC>APRS,TCPIP*,qAC,T2XYZ:=/5L!!<*e7>7P[test');
    expect(fix).toMatchObject({
      latitude: expect.closeTo(49.5, 4),
      longitude: expect.closeTo(-72.75, 4),
      comment: 'test',
    });
  });

  it('decodes a Mic-E position and cuts the device mark', () => {
    const fix = parse('TA1ABC-7>S32U6T,qAR,TA2IG:`(_fn"Oj/`hello_"');
    expect(fix).toMatchObject({
      latitude: expect.closeTo(33.4273, 4),
      longitude: expect.closeTo(-12.129, 4),
      comment: 'hello',
      tocall: null,
      device: { vendor: 'Yaesu', model: 'FTM-350' },
    });
  });

  it('ignores objects, items, third-party packets and server comments', () => {
    for (const line of [
      'TA1ABC>APRS:;LEADER   *092345z4903.50N/07201.75W>',
      'TA1ABC>APRS:)AID #2!4903.50N/07201.75WA',
      'TA1ABC>APRS:}TA9X>APRS:!4903.50N/07201.75W>',
      '# aprsc 2.1.19',
    ]) {
      expect(parseHeader(line)).toBeNull();
    }
  });
});
