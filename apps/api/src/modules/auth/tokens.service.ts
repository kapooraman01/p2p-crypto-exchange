import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as crypto from 'crypto';
import { Response, Request } from 'express';
import { PrismaService } from '../../common/prisma/prisma.service';
import { EnvService } from '../../common/config/env.service';

export interface AccessTokenPayload {
  sub: string;
  role: 'USER' | 'ADMIN';
  username: string;
}

const ACCESS_COOKIE = 'exchange_access';
const REFRESH_COOKIE = 'exchange_refresh';

@Injectable()
export class TokensService {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly env: EnvService,
  ) {}

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private cookieOptions(maxAgeSeconds: number) {
    return {
      httpOnly: true,
      secure: this.env.get('COOKIE_SECURE'),
      sameSite: 'lax' as const,
      domain: this.env.get('COOKIE_DOMAIN'),
      path: '/',
      maxAge: maxAgeSeconds * 1000,
    };
  }

  async issueTokensAndSetCookies(
    res: Response,
    user: { id: string; role: 'USER' | 'ADMIN'; username: string },
  ): Promise<void> {
    const accessTtl = this.env.get('JWT_ACCESS_TTL_SECONDS');
    const refreshTtl = this.env.get('JWT_REFRESH_TTL_SECONDS');

    const accessPayload: AccessTokenPayload = {
      sub: user.id,
      role: user.role,
      username: user.username,
    };
    const accessToken = await this.jwt.signAsync(accessPayload, {
      secret: this.env.get('JWT_ACCESS_SECRET'),
      expiresIn: accessTtl,
    });

    const refreshToken = crypto.randomBytes(48).toString('base64url');
    const tokenHash = this.hashToken(refreshToken);
    const expiresAt = new Date(Date.now() + refreshTtl * 1000);
    await this.prisma.refreshToken.create({
      data: { userId: user.id, tokenHash, expiresAt },
    });

    res.cookie(ACCESS_COOKIE, accessToken, this.cookieOptions(accessTtl));
    res.cookie(REFRESH_COOKIE, refreshToken, this.cookieOptions(refreshTtl));
  }

  clearCookies(res: Response): void {
    const opts = { domain: this.env.get('COOKIE_DOMAIN'), path: '/' };
    res.clearCookie(ACCESS_COOKIE, opts);
    res.clearCookie(REFRESH_COOKIE, opts);
  }

  async rotateRefresh(req: Request, res: Response): Promise<{ userId: string }> {
    const refresh = (req.cookies?.[REFRESH_COOKIE] as string | undefined) || '';
    if (!refresh) throw new UnauthorizedException('Missing refresh token');
    const tokenHash = this.hashToken(refresh);
    const existing = await this.prisma.refreshToken.findUnique({ where: { tokenHash } });
    if (!existing || existing.revokedAt || existing.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token invalid');
    }
    const user = await this.prisma.user.findUnique({ where: { id: existing.userId } });
    if (!user || !user.isActive) throw new UnauthorizedException('User not found or inactive');

    // Rotate: revoke old, issue new
    const newRefresh = crypto.randomBytes(48).toString('base64url');
    const newHash = this.hashToken(newRefresh);
    const newExpiresAt = new Date(Date.now() + this.env.get('JWT_REFRESH_TTL_SECONDS') * 1000);
    await this.prisma.$transaction([
      this.prisma.refreshToken.update({
        where: { id: existing.id },
        data: { revokedAt: new Date(), replacedBy: newHash },
      }),
      this.prisma.refreshToken.create({
        data: { userId: user.id, tokenHash: newHash, expiresAt: newExpiresAt },
      }),
    ]);

    const accessPayload: AccessTokenPayload = {
      sub: user.id,
      role: user.role,
      username: user.username,
    };
    const accessToken = await this.jwt.signAsync(accessPayload, {
      secret: this.env.get('JWT_ACCESS_SECRET'),
      expiresIn: this.env.get('JWT_ACCESS_TTL_SECONDS'),
    });

    res.cookie(ACCESS_COOKIE, accessToken, this.cookieOptions(this.env.get('JWT_ACCESS_TTL_SECONDS')));
    res.cookie(REFRESH_COOKIE, newRefresh, this.cookieOptions(this.env.get('JWT_REFRESH_TTL_SECONDS')));
    return { userId: user.id };
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}

export { ACCESS_COOKIE, REFRESH_COOKIE };
