import { Response } from 'express';

/** What a handler adds to the audit row of its request. */
export interface AuditContext {
  actorUserId?: string | null;
  success?: boolean;
  /** Identifiers only, never free text or personal data. */
  target?: Record<string, string | undefined>;
  /** Write no row for this request. */
  skip?: boolean;
}

export function getAuditContext(res: Response): AuditContext {
  return (res.locals?.audit as AuditContext) ?? {};
}

export function setAuditContext(res: Response, context: AuditContext): void {
  const current = getAuditContext(res);
  res.locals.audit = {
    ...current,
    ...context,
    target: { ...current.target, ...context.target },
  };
}
