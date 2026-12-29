import { derivePath, deriveRoute } from './aprs-path.util';

describe('derivePath', () => {
  it('reads a packet heard directly by an iGate', () => {
    expect(derivePath(['WIDE1-1', 'qAR', 'TA2IG'])).toEqual({
      viaRf: true,
      qConstruct: 'qAR',
      gatingIgate: 'TA2IG',
      usedDigipeaters: [],
      isDirect: true,
    });
  });

  it('lists used digipeaters without aliases', () => {
    expect(
      derivePath(['TA1DIG', 'WIDE1*', 'WIDE2-1', 'qAO', 'TA2IG']),
    ).toMatchObject({ usedDigipeaters: ['TA1DIG'], isDirect: false });
  });

  it('treats internet packets as not via RF', () => {
    expect(derivePath(['TCPIP*', 'qAC', 'T2TURKEY'])).toEqual({
      viaRf: false,
      qConstruct: 'qAC',
      gatingIgate: null,
      usedDigipeaters: [],
      isDirect: false,
    });
    expect(derivePath(['TCPXX*', 'qAR', 'TA2IG']).viaRf).toBe(false);
  });

  it('does not count DMR gateway packets as RF', () => {
    const path = ['DMR*', 'qAR', 'TA1OT'];
    for (const destination of ['APBM1D', 'APDG03']) {
      expect(derivePath(path, destination)).toMatchObject({
        viaRf: false,
        gatingIgate: null,
        usedDigipeaters: [],
      });
    }
    expect(deriveRoute(['qAR', 'TA1OT'], 'APBM1D').link).toBe('dmr');
    expect(deriveRoute(path, 'APBM1D').hops).toEqual([
      { role: 'radio', callSign: null },
      { role: 'dmr', callSign: 'BrandMeister' },
      { role: 'internet', callSign: null },
    ]);
  });

  it('keeps an unnamed digipeater in the route', () => {
    expect(
      deriveRoute(['WIDE1*', 'qAR', 'TA2IG']).hops.map((hop) => hop.role),
    ).toEqual(['radio', 'digipeater', 'igate', 'internet']);
  });
});
