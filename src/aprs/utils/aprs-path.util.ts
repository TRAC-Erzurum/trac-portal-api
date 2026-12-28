/** What the path of an APRS-IS packet says about how it arrived. Pure. */

export interface AprsPath {
  viaRf: boolean;
  qConstruct: string | null;
  gatingIgate: string | null;
  usedDigipeaters: string[];
  isDirect: boolean;
}

/** Generic path aliases, which are not stations. */
const ALIAS =
  /^((WIDE|TRACE|SGATE|HOP)\d*(-\d+)?|RELAY|ECHO|GATE|NOGATE|RFONLY|TCPIP|TCPXX)$/;

/** `path` is the header after the destination, split on commas. */
export function derivePath(path: string[]): AprsPath {
  const q = path.findIndex((entry) => /^qA.$/.test(entry));
  const rfPath = q < 0 ? path : path.slice(0, q);
  const qConstruct = q < 0 ? null : path[q];

  const viaRf =
    ['qAR', 'qAO', 'qAo'].includes(qConstruct) &&
    !path.some((entry) => /^TCP(IP|XX)/.test(entry));

  let lastUsed = -1;
  rfPath.forEach((entry, i) => {
    if (entry.endsWith('*')) lastUsed = i;
  });

  const igate = viaRf ? path[q + 1]?.replace(/\*$/, '') : null;
  return {
    viaRf,
    qConstruct,
    gatingIgate: igate && igate.length <= 9 ? igate : null,
    usedDigipeaters: rfPath
      .slice(0, lastUsed + 1)
      .map((entry) => entry.replace(/\*$/, ''))
      .filter((entry) => !ALIAS.test(entry)),
    isDirect: viaRf && lastUsed < 0,
  };
}
