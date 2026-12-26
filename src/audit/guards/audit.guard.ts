import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request, Response } from 'express';
import { AuthUser } from '../../auth/types/auth.types';
import {
  AUDIT_ACTION_KEY,
  type AuditActionMetadata,
  SKIP_AUDIT_KEY,
} from '../decorators/audit.decorators';
import { AuditLogService } from '../services/audit-log.service';
import { getAuditContext } from '../utils/audit-context';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const USER_AGENT_MAX = 512;

/**
 * Records state-changing requests. Registered as the first global guard, so it
 * also sees the requests the later guards refuse. It never refuses one itself:
 * the row is written when the response closes, once the actor is known.
 */
@Injectable()
export class AuditGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auditLogService: AuditLogService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;

    const targets = [context.getHandler(), context.getClass()];
    const named = this.reflector.get<AuditActionMetadata | undefined>(
      AUDIT_ACTION_KEY,
      context.getHandler(),
    );
    const req = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>();
    const skipped = this.reflector.getAllAndOverride<boolean>(
      SKIP_AUDIT_KEY,
      targets,
    );
    if (!named && (skipped || !MUTATING_METHODS.has(req.method))) return true;

    const res = context.switchToHttp().getResponse<Response>();
    const action = named?.action ?? derivedAction(context);
    // Read now: the socket, and with it `req.ip`, may be gone at `close`.
    const request = {
      method: req.method,
      route: String(req.route?.path ?? ''),
      params: { ...req.params },
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent']?.slice(0, USER_AGENT_MAX) ?? null,
    };

    res.once('close', () => {
      const audit = getAuditContext(res);
      if (audit.skip) return;
      const sessionUser = named?.actorFromContext ? undefined : req.user;
      const actorUserId = audit.actorUserId ?? sessionUser?.id;
      if (!actorUserId) return;

      void this.auditLogService.record({
        actorUserId,
        sessionUser: sessionUser?.id === actorUserId ? sessionUser : undefined,
        action,
        method: request.method,
        route: request.route,
        target: { ...request.params, ...audit.target },
        statusCode: res.statusCode,
        success: audit.success ?? res.statusCode < 400,
        ip: request.ip,
        userAgent: request.userAgent,
      });
    });
    return true;
  }
}

/** `AttendeeController.create` is `attendee.create`. */
function derivedAction(context: ExecutionContext): string {
  const controller = context.getClass().name.replace(/Controller$/, '');
  return `${controller.charAt(0).toLowerCase()}${controller.slice(1)}.${context.getHandler().name}`;
}
