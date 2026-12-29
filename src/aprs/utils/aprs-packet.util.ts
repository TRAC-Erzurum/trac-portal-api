/**
 * One APRS-IS line → the fields the portal stores. Lines are handled as
 * latin1 (one byte per character), because Mic-E data is binary; comments are
 * then read as UTF-8. Pure.
 */
import { aprsParser } from 'js-aprs-fap';
import { toMaidenhead } from '../../qth/utils/maidenhead.util';
import {
  AprsSendingDevice,
  deviceByMicE,
  deviceByTocall,
} from './aprs-devices.util';
import { AprsPath, derivePath } from './aprs-path.util';

export interface AprsHeader {
  /** With the SSID, as sent. */
  source: string;
  destination: string;
  path: string[];
  info: string;
}

export interface AprsPositionFix {
  latitude: number;
  longitude: number;
  ambiguity: number;
  courseDeg: number | null;
  speedKmh: number | null;
  altitudeM: number | null;
  gridSquare: string;
  symbolTable: string | null;
  symbolCode: string | null;
  comment: string | null;
  tocall: string | null;
  device: AprsSendingDevice | null;
  path: AprsPath;
}

const parser = new aprsParser();

/** Null for server comments, third-party packets, objects and items. */
export function parseHeader(line: string): AprsHeader | null {
  if (line.startsWith('#')) return null;
  const match = /^([^>:]+)>([^,:]+)((?:,[^,:]+)*):([\s\S]+)$/.exec(line);
  if (!match) return null;
  const [, source, destination, path, info] = match;
  if (/^[};)]/.test(info)) return null;
  return { source, destination, path: path.split(',').slice(1), info };
}

/** Null when the packet carries no usable position. */
export function parsePosition(
  line: string,
  header: AprsHeader,
): AprsPositionFix | null {
  let packet: any;
  try {
    packet = parser.parseaprs(line);
  } catch {
    return null;
  }
  const { latitude, longitude } = packet;
  if (
    packet.type !== 'location' ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) >= 90 ||
    Math.abs(longitude) >= 180
  ) {
    return null;
  }

  const isMicE = packet.format === 'mice';
  let comment = toText(packet.comment);
  let device: AprsSendingDevice | null;
  if (isMicE) {
    // The comment starts after type, longitude, speed, course and symbol.
    const mark = deviceByMicE(header.info.slice(9).replace(/[\r\n]+$/, ''));
    device = mark?.device ?? null;
    if (mark && comment) {
      if (comment.startsWith(mark.prefix)) {
        comment = comment.slice(mark.prefix.length);
      }
      if (mark.suffix && comment.endsWith(mark.suffix)) {
        comment = comment.slice(0, -mark.suffix.length);
      }
    }
  } else {
    device = deviceByTocall(header.destination);
  }

  return {
    latitude,
    longitude,
    ambiguity: packet.posambiguity ?? 0,
    courseDeg: toNumber(packet.course),
    speedKmh: toNumber(packet.speed),
    altitudeM: toNumber(packet.altitude),
    gridSquare: toMaidenhead(latitude, longitude),
    symbolTable: toSymbol(packet.symboltable),
    symbolCode: toSymbol(packet.symbolcode),
    comment: comment?.trim() || null,
    // A Mic-E destination is encoded position data, not a call.
    tocall:
      !isMicE && header.destination.length <= 9 ? header.destination : null,
    device,
    path: derivePath(header.path, header.destination),
  };
}

function toText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return (
    Buffer.from(value, 'latin1')
      .toString('utf8')
      // eslint-disable-next-line no-control-regex
      .replace(/[\x00-\x1f\x7f]/g, '')
  );
}

function toNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function toSymbol(value: unknown): string | null {
  return typeof value === 'string' && /^[\x21-\x7e]$/.test(value)
    ? value
    : null;
}
