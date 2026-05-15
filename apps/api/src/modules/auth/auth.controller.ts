import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  ForgotPasswordDtoSchema,
  LoginDtoSchema,
  ResetPasswordDtoSchema,
  SignupDtoSchema,
  VerifyTotpDtoSchema,
} from '@exchange/shared';
import { ZodBody } from '../../common/pipes/zod-body.pipe';
import { UsersService } from '../users/users.service';
import { TokensService } from './tokens.service';
import { PasswordResetService } from './password-reset.service';
import { TotpService } from './totp.service';
import { Public } from '../../common/auth/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/auth/current-user.decorator';
import { EnvService } from '../../common/config/env.service';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly users: UsersService,
    private readonly tokens: TokensService,
    private readonly reset: PasswordResetService,
    private readonly totp: TotpService,
    private readonly env: EnvService,
  ) {}

  @Public()
  @Throttle({ short: { limit: 20, ttl: 60_000 } })
  @Post('signup')
  async signup(
    @Body(ZodBody(SignupDtoSchema)) body: any,
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = await this.users.createWithPassword(body);
    await this.tokens.issueTokensAndSetCookies(res, user);
    return this.users.getMe(user.id);
  }

  @Public()
  @Throttle({ short: { limit: 10, ttl: 60_000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(ZodBody(LoginDtoSchema)) body: any,
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = await this.users.findByEmailWithPassword(body.email);
    if (!user || !(await this.users.verifyPassword(user, body.password))) {
      throw new UnauthorizedException({ message: 'Invalid credentials', reasonCode: 'INVALID_CREDENTIALS' });
    }
    await this.tokens.issueTokensAndSetCookies(res, user);
    return this.users.getMe(user.id);
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.tokens.clearCookies(res);
    return { ok: true };
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.tokens.rotateRefresh(req, res);
    return { ok: true };
  }

  @Get('me')
  async me(@CurrentUser() user: AuthUser) {
    return this.users.getMe(user.id);
  }

  @Public()
  @Throttle({ short: { limit: 3, ttl: 60_000 } })
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  async forgotPassword(@Body(ZodBody(ForgotPasswordDtoSchema)) body: any) {
    await this.reset.start(body.email);
    return { ok: true };
  }

  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  async resetPassword(@Body(ZodBody(ResetPasswordDtoSchema)) body: any) {
    await this.reset.complete(body.token, body.password);
    return { ok: true };
  }

  // ----- TOTP (lazy enrollment, used by withdrawal/dispute flows) -----
  @Post('totp/enroll')
  async enrollTotp(@CurrentUser() user: AuthUser) {
    return this.totp.beginEnrollment(user.id, user.email);
  }

  @Post('totp/verify')
  @HttpCode(HttpStatus.OK)
  async verifyTotp(
    @CurrentUser() user: AuthUser,
    @Body(ZodBody(VerifyTotpDtoSchema)) body: any,
  ) {
    const ok = await this.totp.verify(user.id, body.code);
    return { ok };
  }

  // ----- Google OAuth -----
  @Public()
  @UseGuards(AuthGuard('google'))
  @Get('google')
  googleStart() {
    // Passport will redirect.
  }

  @Public()
  @UseGuards(AuthGuard('google'))
  @Get('google/callback')
  async googleCallback(@Req() req: Request, @Res() res: Response) {
    const user = req.user as { id: string; role: 'USER' | 'ADMIN'; username: string };
    await this.tokens.issueTokensAndSetCookies(res, user);
    res.redirect(`${this.env.get('WEB_PUBLIC_URL')}/dashboard`);
  }
}
