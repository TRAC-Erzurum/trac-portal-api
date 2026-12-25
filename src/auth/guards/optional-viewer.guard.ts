import { ExecutionContext, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { AuthUser } from '../types/auth.types';

/**
 * For `@Public()` routes that only personalise presentation. A valid session is
 * exposed as `req.viewer`; without one the request goes on anonymously.
 * `req.user` stays unset, so it grants nothing.
 */
@Injectable()
export class OptionalViewerGuard extends AuthGuard('jwt') {
  getAuthenticateOptions(_context: ExecutionContext) {
    return { property: 'viewer' };
  }

  handleRequest<TUser = AuthUser>(err: unknown, user: unknown): TUser {
    return (err || !user ? undefined : user) as TUser;
  }
}
