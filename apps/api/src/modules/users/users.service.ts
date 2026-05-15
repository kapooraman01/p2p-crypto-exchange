import { BadRequestException, Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';
import { PrismaService } from '../../common/prisma/prisma.service';
import { KycStatus, User, UserRole } from '@prisma/client';
import type { MeResponse } from '@exchange/shared';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async createWithPassword(input: {
    email: string;
    username: string;
    displayName: string;
    password: string;
  }): Promise<User> {
    const email = input.email.toLowerCase();
    const usernameLower = input.username.toLowerCase();

    const existing = await this.prisma.user.findFirst({
      where: { OR: [{ email }, { username: usernameLower }] },
    });
    if (existing) {
      if (existing.email === email) {
        throw new BadRequestException({ message: 'Email already in use', reasonCode: 'EMAIL_TAKEN' });
      }
      throw new BadRequestException({
        message: 'Username already in use',
        reasonCode: 'USERNAME_TAKEN',
      });
    }

    const passwordHash = await argon2.hash(input.password);
    return this.prisma.user.create({
      data: {
        email,
        username: usernameLower,
        displayName: input.displayName,
        passwordHash,
        role: UserRole.USER,
        isActive: true,
        kyc: { create: { status: KycStatus.NONE, provider: 'mock' } },
      },
    });
  }

  async findOrCreateGoogleUser(input: {
    email: string;
    googleSub: string;
    displayName: string;
  }): Promise<User> {
    const found =
      (await this.prisma.user.findUnique({ where: { googleSub: input.googleSub } })) ||
      (await this.prisma.user.findUnique({ where: { email: input.email } }));
    if (found) {
      if (!found.googleSub) {
        await this.prisma.user.update({
          where: { id: found.id },
          data: { googleSub: input.googleSub },
        });
      }
      return found;
    }

    // Derive a unique username
    let base = input.email
      .split('@')[0]
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '');
    if (base.length < 3) base = `user${Math.random().toString(36).slice(2, 7)}`;
    let username = base;
    let suffix = 0;
    while (await this.prisma.user.findUnique({ where: { username } })) {
      suffix += 1;
      username = `${base}${suffix}`;
    }

    return this.prisma.user.create({
      data: {
        email: input.email,
        username,
        displayName: input.displayName || username,
        googleSub: input.googleSub,
        role: UserRole.USER,
        isActive: true,
        kyc: { create: { status: KycStatus.NONE, provider: 'mock' } },
      },
    });
  }

  async findByEmailWithPassword(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  }

  async verifyPassword(user: User, password: string): Promise<boolean> {
    if (!user.passwordHash) return false;
    return argon2.verify(user.passwordHash, password);
  }

  async getMe(userId: string): Promise<MeResponse> {
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { kyc: true },
    });
    return {
      id: u.id,
      email: u.email,
      username: u.username,
      displayName: u.displayName,
      role: u.role,
      isActive: u.isActive,
      totpEnabled: !!u.totpSecret,
      kycStatus: (u.kyc?.status ?? 'NONE') as MeResponse['kycStatus'],
    };
  }

  async setPassword(userId: string, newPassword: string): Promise<void> {
    const passwordHash = await argon2.hash(newPassword);
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash } });
  }
}
