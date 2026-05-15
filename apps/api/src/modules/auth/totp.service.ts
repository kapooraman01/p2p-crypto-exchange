import { BadRequestException, Injectable } from '@nestjs/common';
import { authenticator } from 'otplib';
import * as QRCode from 'qrcode';
import { PrismaService } from '../../common/prisma/prisma.service';

@Injectable()
export class TotpService {
  constructor(private readonly prisma: PrismaService) {}

  async beginEnrollment(userId: string, accountLabel: string): Promise<{ secret: string; otpauthUrl: string; qrDataUrl: string }> {
    const secret = authenticator.generateSecret();
    const otpauthUrl = authenticator.keyuri(accountLabel, 'P2P Exchange', secret);
    const qrDataUrl = await QRCode.toDataURL(otpauthUrl);
    // Persist provisional secret immediately; it's only "active" after the first verify.
    await this.prisma.user.update({ where: { id: userId }, data: { totpSecret: secret } });
    return { secret, otpauthUrl, qrDataUrl };
  }

  async verify(userId: string, code: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.totpSecret) {
      throw new BadRequestException({ message: 'TOTP not enrolled', reasonCode: 'TOTP_NOT_ENROLLED' });
    }
    return authenticator.verify({ token: code, secret: user.totpSecret });
  }

  async requireValidCode(userId: string, code: string | undefined | null): Promise<void> {
    if (!code) {
      throw new BadRequestException({
        message: 'TOTP code required for this action',
        reasonCode: 'TOTP_REQUIRED',
      });
    }
    const ok = await this.verify(userId, code);
    if (!ok) {
      throw new BadRequestException({ message: 'Invalid TOTP code', reasonCode: 'TOTP_INVALID' });
    }
  }
}
