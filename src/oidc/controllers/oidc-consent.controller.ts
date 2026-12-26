import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import { Response } from 'express';
import { AuditAction } from '../../audit/decorators/audit.decorators';
import { setAuditContext } from '../../audit/utils/audit-context';
import { safeId } from '../../shared/logging/event-logger';
import { AllowWithoutCallsign } from '../../auth/decorators/allow-without-callsign.decorator';
import { RequestWithUser } from '../../shared/types/request.types';
import { AuthorizationRequestDto } from '../dto/authorization-request.dto';
import { OidcService } from '../services/oidc.service';

/**
 * Called by the UI consent page with the original authorization request.
 * Requires a portal session; a user without a call sign may still sign in
 * (they are simply reported `verified: false`).
 */
@Controller('oidc/consent')
@AllowWithoutCallsign()
export class OidcConsentController {
  constructor(private readonly oidcService: OidcService) {}

  // Recorded only when it signs the user in: the handler then names the actor.
  @Post('context')
  @HttpCode(200)
  @AuditAction('oidc.silentSignIn', { actorFromContext: true })
  async context(
    @Body() params: AuthorizationRequestDto,
    @Req() req: RequestWithUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.oidcService.getConsentContext(params, req.user.id, () =>
      setAuditContext(res, {
        actorUserId: req.user.id,
        target: { clientId: safeId(params.client_id) },
      }),
    );
  }

  @Post('approve')
  @HttpCode(200)
  @AuditAction('oidc.consentApprove')
  async approve(
    @Body() params: AuthorizationRequestDto,
    @Req() req: RequestWithUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    setAuditContext(res, { target: { clientId: safeId(params.client_id) } });
    return this.oidcService.approve(params, req.user.id);
  }

  @Post('deny')
  @HttpCode(200)
  @AuditAction('oidc.consentDeny')
  async deny(
    @Body() params: AuthorizationRequestDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    setAuditContext(res, { target: { clientId: safeId(params.client_id) } });
    return this.oidcService.deny(params);
  }
}
