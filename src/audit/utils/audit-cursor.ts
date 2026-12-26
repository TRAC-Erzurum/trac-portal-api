import { BadRequestException } from '@nestjs/common';
import { isUUID } from 'class-validator';

/** Position of the last row of a page, in `(createdAt, id)` order. */
export interface AuditCursor {
  createdAt: Date;
  id: string;
}

export function encodeCursor({ createdAt, id }: AuditCursor): string {
  return Buffer.from(JSON.stringify([createdAt.toISOString(), id])).toString(
    'base64url',
  );
}

export function decodeCursor(cursor: string): AuditCursor {
  try {
    const [at, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString());
    const createdAt = new Date(at);
    if (!Number.isNaN(createdAt.getTime()) && isUUID(id)) {
      return { createdAt, id };
    }
  } catch {
    // Reported below.
  }
  throw new BadRequestException('error.invalidData');
}
