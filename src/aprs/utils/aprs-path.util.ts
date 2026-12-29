/** What the path of an APRS-IS packet says about how it arrived. Pure. */

export interface AprsPath {
  viaRf: boolean;
  qConstruct: string | null;
  gatingIgate: string | null;
  usedDigipeaters: string[];
  isDirect: boolean;
}

/** How a packet reached APRS-IS. */
export type AprsLink = 'dmr' | 'rf' | 'internet' | null;

export interface AprsHop {
  role: 'radio' | 'digipeater' | 'igate' | 'dmr' | 'internet';
  /** Only for a real station, or the DMR network when it is known. */
  callSign: string | null;
}

export interface AprsRoute {
  link: AprsLink;
  /** In travel order; empty for internet-only and unknown packets. */
  hops: AprsHop[];
}

/** Generic path aliases, which are not stations. */
const ALIAS =
  /^((WIDE|TRACE|SGATE|HOP)\d*(-\d+)?|RELAY|ECHO|GATE|NOGATE|RFONLY|TCPIP|TCPXX)$/;

/** BrandMeister's destination; its DMR gateway packets look gated from RF. */
const BRANDMEISTER = /^APBM/;

function isDmr(path: string[], destination: string | null): boolean {
  return (
    BRANDMEISTER.test(destination ?? '') ||
    path.some((entry) => /^DMR\*?$/.test(entry))
  );
}

/** `path` is the header after the destination, split on commas. */
export function derivePath(
  path: string[],
  destination: string | null = null,
): AprsPath {
  const q = path.findIndex((entry) => /^qA.$/.test(entry));
  const rfPath = q < 0 ? path : path.slice(0, q);
  const qConstruct = q < 0 ? null : path[q];

  // A DMR gateway packet is not RF: nothing in its path heard it on the air.
  if (isDmr(path, destination)) {
    return {
      viaRf: false,
      qConstruct,
      gatingIgate: null,
      usedDigipeaters: [],
      isDirect: false,
    };
  }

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

/** The same header read as a route, for display. */
export function deriveRoute(
  path: string[],
  destination: string | null = null,
): AprsRoute {
  const radio: AprsHop = { role: 'radio', callSign: null };
  const internet: AprsHop = { role: 'internet', callSign: null };

  if (isDmr(path, destination)) {
    const network = BRANDMEISTER.test(destination ?? '')
      ? 'BrandMeister'
      : null;
    return {
      link: 'dmr',
      hops: [radio, { role: 'dmr', callSign: network }, internet],
    };
  }

  const { viaRf, qConstruct, gatingIgate, usedDigipeaters, isDirect } =
    derivePath(path, destination);
  if (!viaRf) {
    const online =
      qConstruct || path.some((entry) => /^TCP(IP|XX)/.test(entry));
    return { link: online ? 'internet' : null, hops: [] };
  }

  // Digipeated through aliases only: a digipeater with no name.
  const digipeaters = usedDigipeaters.length
    ? usedDigipeaters
    : isDirect
      ? []
      : [null];
  return {
    link: 'rf',
    hops: [
      radio,
      ...digipeaters.map((callSign): AprsHop => ({
        role: 'digipeater',
        callSign,
      })),
      { role: 'igate', callSign: gatingIgate },
      internet,
    ],
  };
}
