import { buildLogins, MAX_LOGIN_LINE_BYTES } from './aprs-filter.util';

describe('buildLogins', () => {
  it('builds one receive-only login with a b/ entry per call sign', () => {
    expect(buildLogins('TA9TRC', '0', ['TA2B', 'TA1A'])).toEqual([
      {
        loginId: 'TA9TRC',
        line: 'user TA9TRC pass -1 vers trac-portal 1.0 filter b/TA1A*/TA2B*',
        callSigns: ['TA1A', 'TA2B'],
      },
    ]);
  });

  it('splits by 512 bytes and skips the configured SSID', () => {
    const calls = Array.from({ length: 150 }, (_, i) => `TA1${100 + i}`);
    const logins = buildLogins('TA9TRC', 'L1', calls);

    expect(logins.map((login) => login.loginId)).toEqual([
      'TA9TRC-L1',
      'TA9TRC-L2',
      'TA9TRC-L3',
    ]);
    expect(logins.flatMap((login) => login.callSigns)).toEqual(calls);
    for (const { line } of logins) {
      expect(Buffer.byteLength(`${line}\r\n`)).toBeLessThanOrEqual(
        MAX_LOGIN_LINE_BYTES,
      );
    }
  });
});
