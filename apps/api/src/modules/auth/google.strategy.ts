import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy, VerifyCallback } from 'passport-google-oauth20';
import { EnvService } from '../../common/config/env.service';
import { UsersService } from '../users/users.service';

@Injectable()
export class GoogleStrategy extends PassportStrategy(Strategy, 'google') {
  private readonly enabled: boolean;

  constructor(env: EnvService, private readonly users: UsersService) {
    const clientID = env.get('GOOGLE_OAUTH_CLIENT_ID') || 'disabled';
    const clientSecret = env.get('GOOGLE_OAUTH_CLIENT_SECRET') || 'disabled';
    super({
      clientID,
      clientSecret,
      callbackURL: env.get('GOOGLE_OAUTH_CALLBACK_URL'),
      scope: ['email', 'profile'],
    });
    this.enabled = !!env.get('GOOGLE_OAUTH_CLIENT_ID');
  }

  async validate(
    _accessToken: string,
    _refreshToken: string,
    profile: any,
    done: VerifyCallback,
  ): Promise<void> {
    if (!this.enabled) {
      return done(new UnauthorizedException('Google OAuth not configured'), false as unknown as any);
    }
    try {
      const email = profile.emails?.[0]?.value as string | undefined;
      const googleSub = profile.id as string;
      const name = profile.displayName as string;
      if (!email) {
        return done(new UnauthorizedException('Google account has no email'), false as unknown as any);
      }
      const user = await this.users.findOrCreateGoogleUser({
        email: email.toLowerCase(),
        googleSub,
        displayName: name || email.split('@')[0],
      });
      done(null, user);
    } catch (err) {
      done(err as Error, false as unknown as any);
    }
  }
}
