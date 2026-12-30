import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request, Response } from 'express';
import { Observable, tap } from 'rxjs';
import {
  AUDIT_ACTION_KEY,
  type AuditActionMetadata,
  SKIP_AUDIT_KEY,
} from '../decorators/audit.decorators';
import { getAuditContext, setAuditContext } from '../utils/audit-context';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** Checked in this order; the first non-empty string becomes the label. */
const LABEL_FIELDS = ['name', 'title', 'callSign', 'label', 'code'] as const;
const LABEL_MAX = 200;

/**
 * Fills the audit target from the response body of an audited request, so the
 * audit list can show what was created or changed without reading other tables.
 * It only reads the body; the response is never changed. Values the handler set
 * with `setAuditContext` win over these.
 */
@Injectable()
export class AuditTargetInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();

    const req = context.switchToHttp().getRequest<Request>();
    const named = this.reflector.get<AuditActionMetadata | undefined>(
      AUDIT_ACTION_KEY,
      context.getHandler(),
    );
    const skipped = this.reflector.getAllAndOverride<boolean>(SKIP_AUDIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    // Same rule as AuditGuard: named routes, and mutating routes not skipped.
    if (!named && (skipped || !MUTATING_METHODS.has(req.method))) {
      return next.handle();
    }

    const res = context.switchToHttp().getResponse<Response>();
    return next
      .handle()
      .pipe(tap((body) => captureResponseTarget(req, res, body)));
  }
}

/**
 * Adds `id` and `label` from the body, but only when the body is the record the
 * route is about: the route has no id yet (create), or the body's id is the
 * route's id. A child record returned by a parent route (for example a check-in
 * on a net) is not used, so the label never names the wrong thing.
 */
function captureResponseTarget(
  req: Request,
  res: Response,
  body: unknown,
): void {
  try {
    if (
      typeof body !== 'object' ||
      body === null ||
      Array.isArray(body) ||
      Buffer.isBuffer(body)
    ) {
      return;
    }
    const record = body as Record<string, unknown>;
    const bodyId = typeof record.id === 'string' ? record.id : undefined;
    if (!bodyId) return;

    const handlerTarget = getAuditContext(res).target ?? {};
    const current = { ...req.params, ...handlerTarget };
    if (current.id !== undefined && current.id !== bodyId) return;

    const target: Record<string, string> = {};
    if (current.id === undefined) target.id = bodyId;
    if (handlerTarget.label === undefined) {
      const label = firstLabel(record);
      if (label) target.label = label;
    }
    if (Object.keys(target).length > 0) setAuditContext(res, { target });
  } catch {
    // The audit target is best effort; it must never affect the response.
  }
}

function firstLabel(record: Record<string, unknown>): string | undefined {
  for (const field of LABEL_FIELDS) {
    const value = record[field];
    if (typeof value === 'string' && value.trim() !== '') {
      return value.trim().slice(0, LABEL_MAX);
    }
  }
  return undefined;
}
