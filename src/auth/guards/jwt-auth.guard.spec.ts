import { Controller, Get, INestApplication, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import * as cookieParser from 'cookie-parser';
import * as request from 'supertest';
import { UserService } from '../../user/services/user.service';
import { Public } from '../decorators/public.decorator';
import { JwtStrategy } from '../strategies/jwt.strategy';
import { JwtAuthGuard } from './jwt-auth.guard';

const SECRET = 'test-session-secret';

@Controller()
class ProbeController {
  @Public()
  @Get('open')
  open(@Req() req: { user?: { id: string } }) {
    return { userId: req.user?.id ?? null };
  }

  @Get('closed')
  closed(@Req() req: { user: { id: string } }) {
    return { userId: req.user.id };
  }
}

describe('JwtAuthGuard', () => {
  let app: INestApplication;

  const cookie = (secret = SECRET, expiresIn = 3600) =>
    `auth_token=${new JwtService({ secret }).sign({ sub: 'u1' }, { expiresIn })}`;

  const get = (path: string, session?: string) => {
    const req = request(app.getHttpServer()).get(path);
    return session ? req.set('Cookie', session) : req;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PassportModule],
      controllers: [ProbeController],
      providers: [
        JwtStrategy,
        { provide: ConfigService, useValue: { get: () => SECRET } },
        {
          provide: UserService,
          useValue: {
            exists: async () => true,
            findOne: async () => ({ id: 'u1' }),
            getEffectiveRole: async () => 'guest',
          },
        },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('attaches the user of a valid session to a public route', async () => {
    await get('/open', cookie()).expect(200, { userId: 'u1' });
  });

  it.each([
    ['no session', undefined],
    ['a session signed with another key', cookie('other-secret')],
    ['an expired session', cookie(SECRET, -60)],
  ])('stays anonymous on a public route with %s', async (_, session) => {
    await get('/open', session).expect(200, { userId: null });
  });

  it('still requires a valid session elsewhere', async () => {
    await get('/closed').expect(401);
    await get('/closed', cookie(SECRET, -60)).expect(401);
    await get('/closed', cookie()).expect(200, { userId: 'u1' });
  });
});
