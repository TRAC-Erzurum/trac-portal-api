import { createConnection, Socket } from 'net';
import { AprsLogin } from './aprs-filter.util';

const HOST = 'rotate.aprs2.net';
const PORT = 14580;

/** The server sends a `#` comment about every 20 s. */
const IDLE_MS = 90_000;
const BACKOFF_MIN_MS = 5_000;
const BACKOFF_MAX_MS = 5 * 60_000;
/** A connection that lasted this long resets the backoff. */
const STABLE_MS = 60_000;
const MAX_LINE_BYTES = 4096;

/** One TCP connection to APRS-IS; reconnects until closed. */
export class AprsConnection {
  connectedSince: Date | null = null;
  lastLineAt: Date | null = null;

  private socket: Socket | null = null;
  private buffer = '';
  private idle: NodeJS.Timeout | null = null;
  private retry: NodeJS.Timeout | null = null;
  private attempts = 0;
  private closed = false;

  constructor(
    readonly login: AprsLogin,
    private readonly onLine: (line: string) => void,
  ) {}

  get connected(): boolean {
    return this.connectedSince !== null;
  }

  open(): void {
    const socket = createConnection({ host: HOST, port: PORT });
    this.socket = socket;
    this.buffer = '';
    // One byte per character: Mic-E data is binary.
    socket.setEncoding('latin1');
    socket.on('connect', () => {
      this.connectedSince = new Date();
      socket.write(`${this.login.line}\r\n`);
    });
    socket.on('data', (chunk: string) => this.read(chunk));
    // `close` follows and reconnects.
    socket.on('error', () => undefined);
    socket.on('close', () => this.reconnect(socket));
    this.armIdle();
  }

  close(): void {
    this.closed = true;
    if (this.idle) clearTimeout(this.idle);
    if (this.retry) clearTimeout(this.retry);
    this.connectedSince = null;
    this.socket?.destroy();
    this.socket = null;
  }

  private read(chunk: string): void {
    const lines = (this.buffer + chunk).split('\n');
    this.buffer = lines.pop() ?? '';
    if (this.buffer.length > MAX_LINE_BYTES) this.buffer = '';
    if (!lines.length) return;

    this.lastLineAt = new Date();
    this.armIdle();
    if (
      this.connectedSince &&
      this.lastLineAt.getTime() - this.connectedSince.getTime() > STABLE_MS
    ) {
      this.attempts = 0;
    }
    for (const line of lines) this.onLine(line.replace(/\r$/, ''));
  }

  private armIdle(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => this.socket?.destroy(), IDLE_MS);
  }

  private reconnect(socket: Socket): void {
    if (this.closed || socket !== this.socket) return;
    if (this.idle) clearTimeout(this.idle);
    this.connectedSince = null;
    const delay = Math.min(
      BACKOFF_MAX_MS,
      BACKOFF_MIN_MS * 2 ** this.attempts++,
    );
    // Jitter: between half and all of the delay, never under the minimum.
    this.retry = setTimeout(
      () => this.open(),
      Math.max(BACKOFF_MIN_MS, delay * (0.5 + Math.random() / 2)),
    );
  }
}
