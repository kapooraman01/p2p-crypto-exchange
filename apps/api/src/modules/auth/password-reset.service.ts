import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import * as crypto from 'crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { EnvService } from '../../common/config/env.service';
import { UsersService } from '../users/users.service';

const TOKEN_TTL_MS = 30 * 60 * 1000;

@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly env: EnvService,
    private readonly users: UsersService,
  ) {}

  private hash(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  async start(email: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (!user || !user.passwordHash) {
      // Don't reveal account existence
      this.logger.debug(`Reset requested for unknown or OAuth-only email: ${email}`);
      return;
    }

    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = this.hash(token);
    const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);
    await this.prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash, expiresAt },
    });

    const resetUrl = `${this.env.get('WEB_PUBLIC_URL')}/reset-password?token=${token}`;
    await this.email.send({
      to: user.email,
      subject: 'Reset your password',
      text:
        `Hi ${user.displayName},\n\n` +
        `We received a request to reset your password.\n` +
        `Use this link within 30 minutes:\n\n${resetUrl}\n\n` +
        `If you didn't request this, ignore this email.\n`,
    });
  }

  async complete(token: string, newPassword: string): Promise<void> {
    if (!token) throw new BadRequestException('Missing token');
    const tokenHash = this.hash(token);
    const record = await this.prisma.passwordResetToken.findUnique({ where: { tokenHash } });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new BadRequestException({ message: 'Invalid or expired token', reasonCode: 'INVALID_RESET_TOKEN' });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      });
    });
    await this.users.setPassword(record.userId, newPassword);
  }
}
