import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class KycRequiredGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const user = ctx.switchToHttp().getRequest().user as { id: string } | undefined;
    if (!user) throw new ForbiddenException({ message: 'Login required', reasonCode: 'UNAUTHENTICATED' });
    const u = await this.prisma.user.findUnique({
      where: { id: user.id },
      include: { kyc: true },
    });
    if (!u) throw new ForbiddenException({ message: 'User not found', reasonCode: 'USER_NOT_FOUND' });
    if (!u.isActive)
      throw new ForbiddenException({ message: 'Account is banned', reasonCode: 'USER_INACTIVE' });
    if (u.kyc?.status !== 'APPROVED')
      throw new ForbiddenException({
        message: 'KYC verification required',
        reasonCode: 'KYC_REQUIRED',
      });
    return true;
  }
}
