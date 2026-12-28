/** APRS-IS login lines and server side filters. Pure. */

export const MAX_LOGIN_LINE_BYTES = 512;

const CALL_SIGN = /^[A-Z0-9]{3,9}$/;

export interface AprsLogin {
  /** `CALL` or `CALL-SSID`, as sent in the login line. */
  loginId: string;
  /** Without CRLF. */
  line: string;
  callSigns: string[];
}

/**
 * One `b/CALL*` entry per call sign. When a line would exceed 512 bytes with
 * CRLF, the rest goes to extra logins with SSIDs `L1`, `L2`… (the configured
 * SSID is skipped). Sorted, so unchanged entries give unchanged lines.
 */
export function buildLogins(
  loginCallSign: string,
  loginSsid: string | null,
  callSigns: string[],
): AprsLogin[] {
  const configured = loginSsid ?? '0';
  const sorted = [...new Set(callSigns)]
    .filter((call) => CALL_SIGN.test(call))
    .sort();

  let extra = 0;
  const nextSsid = (): string => {
    let ssid: string;
    do ssid = `L${++extra}`;
    while (ssid === configured);
    return ssid;
  };
  const start = (ssid: string): AprsLogin => {
    const loginId = ssid === '0' ? loginCallSign : `${loginCallSign}-${ssid}`;
    return {
      loginId,
      line: `user ${loginId} pass -1 vers trac-portal 1.0 filter b`,
      callSigns: [],
    };
  };

  const logins: AprsLogin[] = [];
  let current: AprsLogin | null = null;
  for (const call of sorted) {
    const entry = `/${call}*`;
    if (
      !current ||
      Buffer.byteLength(`${current.line}${entry}\r\n`) > MAX_LOGIN_LINE_BYTES
    ) {
      current = start(current ? nextSsid() : configured);
      logins.push(current);
    }
    current.line += entry;
    current.callSigns.push(call);
  }
  return logins;
}
