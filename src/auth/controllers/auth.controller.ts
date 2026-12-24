import {
  Controller,
  Get,
  UseGuards,
  Req,
  Res,
  Post,
  Body,
  Ip,
  Inject,
  Param,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { AuthService } from '../services/auth.service';
import { CaptchaService, CAPTCHA_SERVICE } from '../services/captcha.interface';
import { Public } from '../decorators/public.decorator';
import { Roles } from '../decorators/roles.decorator';
import { GlobalRole } from '../enums/role.enum';
import {
  AuthUser,
  PendingGoogleLink,
  PendingSsoRegistration,
} from '../types/auth.types';
import {
  GOOGLE_LINK_COOKIE,
  GOOGLE_LINK_PAGE,
  GOOGLE_LINK_TTL_SECONDS,
} from '../auth.constants';
import {
  ConfirmGoogleLinkPasswordDto,
  SetGoogleLinkPasswordDto,
} from '../dto/google-link.dto';
import { CookieOptions, Request, Response } from 'express';
import { ConfigService } from '@nestjs/config';
import { AllowWithoutCallsign } from '../decorators/allow-without-callsign.decorator';
import { RegisterDto } from '../dto/register.dto';
import { CompleteSsoRegistrationDto } from '../dto/complete-sso-registration.dto';
import { NotFoundException } from '@nestjs/common';
import { LoginDto } from '../dto/login.dto';
import { ApprovePasswordResetDto } from '../dto/approve-password-reset.dto';
import { PasswordResetRequestDto } from '../dto/password-reset-request.dto';
import { MembershipService } from '../../branch/services/membership.service';
import { BranchService } from '../../branch/services/branch.service';
import { UserService } from '../../user/services/user.service';
import { PortalOrBranchLeaderGuard } from '../../branch/guards/portal-or-branch-leader.guard';
import { CallSignRequestService } from '../../call-sign/services/call-sign-request.service';

interface RequestWithUser extends Request {
  user: AuthUser | PendingSsoRegistration | PendingGoogleLink;
}

@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private membershipService: MembershipService,
    private branchService: BranchService,
    private userService: UserService,
    @Inject(CAPTCHA_SERVICE) private captchaService: CaptchaService,
    private configService: ConfigService,
    private callSignRequestService: CallSignRequestService,
  ) {}

  private getCookieOptions(): CookieOptions {
    const cookieOptions: CookieOptions = {
      httpOnly: true,
      secure: this.configService.get<string>('NODE_ENV') === 'production',
      sameSite: 'strict',
      maxAge: 24 * 60 * 60 * 1000,
    };

    const domain = this.configService.get<string>('DOMAIN');
    if (domain && this.configService.get<string>('NODE_ENV') === 'production') {
      cookieOptions.domain = domain;
    }

    return cookieOptions;
  }

  @Public()
  @Get('google')
  @UseGuards(AuthGuard('google'))
  async googleAuth(): Promise<void> {
    // Guard redirects to Google
  }

  @Public()
  @Get('google/callback')
  @UseGuards(AuthGuard('google'))
  async googleAuthRedirect(
    @Req() req: RequestWithUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const payload = req.user;

    if ('pendingGoogleLink' in payload && payload.pendingGoogleLink) {
      res.cookie(
        GOOGLE_LINK_COOKIE,
        this.authService.createGoogleLinkToken(payload),
        {
          ...this.getCookieOptions(),
          maxAge: GOOGLE_LINK_TTL_SECONDS * 1000,
        },
      );
      res.redirect(GOOGLE_LINK_PAGE);
      return;
    }

    if ('pendingSso' in payload && payload.pendingSso) {
      const pending = payload;
      (
        req as Request & { session: { pendingSso?: unknown } }
      ).session.pendingSso = {
        email: pending.email,
        fullName: pending.fullName,
        picture: pending.picture,
        providerId: pending.providerId,
      };
      // Explicitly save session before redirecting to ensure data persists
      return new Promise<void>((resolve) => {
        (
          req as Request & {
            session?: { save: (cb: (err?: Error) => void) => void };
          }
        ).session?.save(() => {
          res.redirect('/register/complete-sso');
          resolve();
        });
      });
    }

    const { access_token } = this.authService.login(payload as AuthUser);
    res.cookie('auth_token', access_token, this.getCookieOptions());
    res.redirect('/');
  }

  @Public()
  @Get('google-link')
  async getGoogleLink(@Req() req: Request): Promise<{ email: string }> {
    return this.authService.getGoogleLink(this.googleLinkToken(req));
  }

  @Public()
  @Post('google-link/confirm-password')
  async confirmGoogleLinkWithPassword(
    @Body() dto: ConfirmGoogleLinkPasswordDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Ip() ip: string,
  ) {
    await this.captchaService.verify(dto.captchaToken, ip);
    const authUser = await this.authService.confirmGoogleLinkWithPassword(
      this.googleLinkToken(req),
      dto.password,
    );
    this.clearGoogleLinkCookie(res);
    const { access_token } = this.authService.login(authUser);
    res.cookie('auth_token', access_token, this.getCookieOptions());
    return { isTemporaryPassword: authUser.isTemporaryPassword };
  }

  @Public()
  @Post('google-link/set-password')
  async confirmGoogleLinkWithNewPassword(
    @Body() dto: SetGoogleLinkPasswordDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { access_token } =
      await this.authService.confirmGoogleLinkWithNewPassword(
        this.googleLinkToken(req),
        dto.newPassword,
      );
    this.clearGoogleLinkCookie(res);
    res.cookie('auth_token', access_token, this.getCookieOptions());
    return { isTemporaryPassword: false };
  }

  private googleLinkToken(req: Request): string | undefined {
    const token: unknown = req.cookies?.[GOOGLE_LINK_COOKIE];
    return typeof token === 'string' ? token : undefined;
  }

  private clearGoogleLinkCookie(res: Response) {
    const { maxAge: _maxAge, ...clearOptions } = this.getCookieOptions();
    res.clearCookie(GOOGLE_LINK_COOKIE, clearOptions);
  }

  @Get('check')
  @AllowWithoutCallsign()
  async checkAuth(@Req() req: RequestWithUser) {
    const authUser = req.user as AuthUser;
    const user = await this.userService.findOne(authUser.id);
    // The session user's own record, so the personal coordinates are included.
    if (user.operator) {
      await this.userService.attachCoordinates(user.operator);
    }
    const operator = user.operator
      ? {
          id: user.operator.id,
          callSign: user.operator.callSign,
          prefix: user.operator.prefix ?? undefined,
          suffix: user.operator.suffix ?? undefined,
          fullName: user.operator.fullName ?? undefined,
          country: user.operator.country ?? undefined,
          city: user.operator.city ?? undefined,
          district: user.operator.district ?? undefined,
          gridSquare: user.operator.gridSquare ?? undefined,
          latitude: user.operator.latitude ?? undefined,
          longitude: user.operator.longitude ?? undefined,
        }
      : undefined;
    const branchMemberships =
      user.operator?.branchMemberships?.map((m) => ({
        branchId: m.branchId,
        role: m.role,
        status: m.status,
        isHeadquarters: m.branch?.isHeadquarters ?? false,
      })) ?? [];

    return {
      user: {
        ...authUser,
        currentBranchId: user.currentBranchId,
        operator,
        branchMemberships,
      },
    };
  }

  @Get('logout')
  @AllowWithoutCallsign()
  logout(@Res({ passthrough: true }) res: Response) {
    const { maxAge, ...clearOptions } = this.getCookieOptions();
    res.clearCookie('auth_token', clearOptions);
  }

  @Public()
  @Get('pending-sso')
  async getPendingSsoRegistration(
    @Req() req: Request & { session: { pendingSso?: Record<string, unknown> } },
  ): Promise<{
    email: string;
    fullName: string;
    picture: string | null;
  }> {
    const data = req.session?.pendingSso;
    if (!data || typeof data !== 'object' || !data.email) {
      throw new NotFoundException('error.notFound');
    }
    return {
      email: String(data.email),
      fullName: data.fullName ? String(data.fullName) : String(data.email),
      picture: data.picture != null ? String(data.picture) : null,
    };
  }

  @Public()
  @Post('complete-sso-registration')
  async completeSsoRegistration(
    @Body() dto: CompleteSsoRegistrationDto,
    @Req() req: Request & { session: { pendingSso?: Record<string, unknown> } },
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = req.session?.pendingSso;
    if (!data || typeof data !== 'object' || !data.email) {
      throw new NotFoundException('error.notFound');
    }

    const pending: PendingSsoRegistration = {
      pendingSso: true,
      email: String(data.email),
      fullName: data.fullName ? String(data.fullName) : String(data.email),
      picture: data.picture != null ? String(data.picture) : null,
      providerId: data.providerId ? String(data.providerId) : null,
    };

    const authUser = await this.authService.completeSsoRegistration(
      pending,
      dto,
    );

    delete req.session.pendingSso;

    const { access_token } = this.authService.login(authUser);
    res.cookie('auth_token', access_token, this.getCookieOptions());
    return { user: authUser };
  }

  @Public()
  @Get('branches')
  async getBranchesForRegistration() {
    return this.branchService.findAll({ includeInactive: false });
  }

  @Public()
  @Post('register')
  async register(
    @Body() dto: RegisterDto,
    @Res({ passthrough: true }) res: Response,
    @Ip() ip: string,
  ) {
    await this.captchaService.verify(dto.captchaToken, ip);
    await this.authService.register(dto);

    const authUser = await this.authService.validateLocalUser(
      dto.email,
      dto.password,
    );

    const { access_token } = this.authService.login(authUser);
    res.cookie('auth_token', access_token, this.getCookieOptions());
  }

  @Public()
  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
    @Ip() ip: string,
  ) {
    await this.captchaService.verify(dto.captchaToken, ip);

    const authUser = await this.authService.validateLocalUser(
      dto.identifier,
      dto.password,
    );

    const { access_token } = this.authService.login(authUser);
    res.cookie('auth_token', access_token, this.getCookieOptions());
    return { isTemporaryPassword: authUser.isTemporaryPassword };
  }

  @Public()
  @Post('password-reset-request')
  async passwordResetRequest(
    @Body() dto: PasswordResetRequestDto,
    @Ip() ip: string,
  ) {
    await this.captchaService.verify(dto.captchaToken, ip);
    await this.authService.createPasswordResetRequest(dto.callSign);
    return { message: 'Talebiniz alındı' };
  }

  @Get('admin/pending-requests/count')
  @UseGuards(PortalOrBranchLeaderGuard)
  @Roles(GlobalRole.GUEST)
  async getAdminPendingRequestsCount(@Req() req: RequestWithUser) {
    const userId = (req.user as AuthUser).id;
    const [membershipCount, passwordResetCount, callSignCount] =
      await Promise.all([
        this.membershipService.getPendingRequestsCountForAdmin(userId),
        this.authService.getPendingPasswordResetRequestsCount(userId),
        this.callSignRequestService.countForApprover(userId),
      ]);
    return { total: membershipCount + passwordResetCount + callSignCount };
  }

  @Get('admin/pending-requests')
  @UseGuards(PortalOrBranchLeaderGuard)
  @Roles(GlobalRole.GUEST)
  async getAdminPendingRequests(@Req() req: RequestWithUser) {
    const userId = (req.user as AuthUser).id;
    const [membershipRequests, passwordResetRequests, callSignRequests] =
      await Promise.all([
        this.membershipService.getPendingRequestsForAdmin(userId),
        this.authService.getPendingPasswordResetRequests(userId),
        this.callSignRequestService.listForApprover(userId),
      ]);
    return {
      membershipRequests: membershipRequests.branches,
      passwordResetRequests,
      callSignRequests,
    };
  }

  @Get('password-reset-requests')
  @UseGuards(PortalOrBranchLeaderGuard)
  @Roles(GlobalRole.GUEST)
  async getPendingPasswordResetRequests(@Req() req: RequestWithUser) {
    const userId = (req.user as AuthUser).id;
    return this.authService.getPendingPasswordResetRequests(userId);
  }

  @Get('password-reset-requests/count')
  @UseGuards(PortalOrBranchLeaderGuard)
  @Roles(GlobalRole.GUEST)
  async getPendingPasswordResetRequestsCount(@Req() req: RequestWithUser) {
    const userId = (req.user as AuthUser).id;
    return {
      count:
        await this.authService.getPendingPasswordResetRequestsCount(userId),
    };
  }

  @Post('password-reset-requests/:id/approve')
  @UseGuards(PortalOrBranchLeaderGuard)
  @Roles(GlobalRole.GUEST)
  async approvePasswordResetRequest(
    @Param('id') id: string,
    @Body() dto: ApprovePasswordResetDto,
    @Req() req: RequestWithUser,
  ) {
    const userId = (req.user as AuthUser).id;
    await this.authService.approvePasswordResetRequest(
      id,
      userId,
      dto.newPassword,
    );
  }

  @Post('password-reset-requests/:id/reject')
  @UseGuards(PortalOrBranchLeaderGuard)
  @Roles(GlobalRole.GUEST)
  async rejectPasswordResetRequest(
    @Param('id') id: string,
    @Req() req: RequestWithUser,
  ) {
    const userId = (req.user as AuthUser).id;
    await this.authService.rejectPasswordResetRequest(id, userId);
    return { message: 'Request rejected' };
  }
}
