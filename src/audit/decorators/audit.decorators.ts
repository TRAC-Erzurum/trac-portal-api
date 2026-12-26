import { SetMetadata } from '@nestjs/common';

export const AUDIT_ACTION_KEY = 'audit:action';
export const SKIP_AUDIT_KEY = 'audit:skip';

export interface AuditActionMetadata {
  action: string;
  /**
   * The actor is only the one the handler puts in the audit context. `req.user`
   * is ignored: on a public route it can be a different, already logged-in user.
   */
  actorFromContext: boolean;
}

/** Names the action key of a handler; also makes a `GET` handler recorded. */
export const AuditAction = (
  action: string,
  options: { actorFromContext?: boolean } = {},
) =>
  SetMetadata<string, AuditActionMetadata>(AUDIT_ACTION_KEY, {
    action,
    actorFromContext: options.actorFromContext ?? false,
  });

/** Leaves a mutating route out of the audit log. */
export const SkipAudit = () => SetMetadata(SKIP_AUDIT_KEY, true);
