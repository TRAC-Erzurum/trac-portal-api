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
