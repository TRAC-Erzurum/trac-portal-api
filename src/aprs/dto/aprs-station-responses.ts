import { AprsHop, AprsLink } from '../utils/aprs-path.util';

export interface AprsStation {
  /** With SSID; bare for SSID 0. */
  callSign: string;
  baseCallSign: string;
  own: boolean;
  latitude: number;
  longitude: number;
  /** Time of this position. */
  positionAt: Date;
  lastHeardAt: Date;
  speedKmh: number | null;
  symbol: { table: string; code: string } | null;
  device: {
    class: string | null;
    vendor: string | null;
    model: string | null;
  } | null;
  link: AprsLink;
  /** Start of the current continuous run of positions; null when it has ended. */
  heardSince: Date | null;
  courseDeg: number | null;
  altitudeM: number | null;
  /** Above 0 the position is deliberately imprecise. */
  ambiguity: number;
  hops: AprsHop[];
  comment: string | null;
  label: string | null;
  /** The paired equipment, only when the caller may open it. */
  equipment: { id: string; label: string; operatorId: string } | null;
}

export interface AprsStationsResponse {
  /** Heard in the last 24 hours. */
  stations: AprsStation[];
  /** The caller's own stations older than that, up to 90 days. */
  ownOlder: AprsStation[];
}

export interface AprsTrackPoint {
  latitude: number;
  longitude: number;
  at: string;
  /** The line breaks before this point. */
  gapBefore: boolean;
}

export interface AprsTrackResponse {
  callSign: string;
  points: AprsTrackPoint[];
}
