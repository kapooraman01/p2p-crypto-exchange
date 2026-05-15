import { BadRequestException, Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { Roles } from '../../common/auth/roles.decorator';
import { PrismaService } from '../../common/prisma/prisma.service';
import { KycService } from '../kyc/kyc.service';
import { ZodBody } from '../../common/pipes/zod-body.pipe';
import { CurrentUser, AuthUser } from '../../common/auth/current-user.decorator';
import { TokensService } from '../auth/tokens.service';
import { WithdrawalsService } from '../wallet-transfer/withdrawals.service';

const ReviewKycSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  reason: z.string().max(512).optional(),
});

const SetActiveSchema = z.object({ isActive: z.boolean() });

const WithdrawalReviewSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  reason: z.string().max(512).optional(),
});

@Roles('ADMIN')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly kyc: KycService,
    private readonly tokens: TokensService,
    private readonly withdrawals: WithdrawalsService,
  ) {}

  @Get('users')
  async listUsers() {
    const rows = await this.prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      include: { kyc: true },
    });
    return rows.map((u) => ({
      id: u.id,
      email: u.email,
      username: u.username,
      displayName: u.displayName,
      role: u.role,
      isActive: u.isActive,
      kycStatus: u.kyc?.status ?? 'NONE',
      createdAt: u.createdAt.toISOString(),
    }));
  }

  @Patch('users/:id/active')
  async setActive(
    @Param('id') id: string,
    @Body(ZodBody(SetActiveSchema)) body: any,
    @CurrentUser() actor: AuthUser,
  ) {
    if (id === actor.id) {
      throw new BadRequestException({ message: 'You cannot toggle your own status', reasonCode: 'SELF_BAN' });
    }
    const updated = await this.prisma.user.update({
      where: { id },
      data: { isActive: body.isActive },
    });
    if (!body.isActive) {
      await this.tokens.revokeAllForUser(id);
    }
    await this.prisma.auditLog.create({
      data: {
        actorId: actor.id,
        action: body.isActive ? 'USER_UNBAN' : 'USER_BAN',
        target: id,
      },
    });
    return { id: updated.id, isActive: updated.isActive };
  }

  @Get('kyc/pending')
  pendingKyc() {
    return this.kyc.adminListPending();
  }

  @Post('kyc/:id/review')
  async reviewKyc(
    @Param('id') id: string,
    @Body(ZodBody(ReviewKycSchema)) body: any,
    @CurrentUser() actor: AuthUser,
  ) {
    await this.kyc.adminReview(id, body.decision, body.reason, actor.id);
    await this.prisma.auditLog.create({
      data: {
        actorId: actor.id,
        action: `KYC_${body.decision}`,
        target: id,
        payload: body.reason ? { reason: body.reason } : undefined,
      },
    });
    return { ok: true };
  }

  @Get('withdrawals/pending')
  pendingWithdrawals() {
    return this.withdrawals.listPending();
  }

  @Post('withdrawals/:id/review')
  async reviewWithdrawal(
    @Param('id') id: string,
    @Body(ZodBody(WithdrawalReviewSchema)) body: any,
    @CurrentUser() actor: AuthUser,
  ) {
    if (body.decision === 'APPROVE') {
      await this.withdrawals.approve(id, actor.id);
    } else {
      await this.withdrawals.reject(id, actor.id, body.reason || 'Rejected by admin');
    }
    await this.prisma.auditLog.create({
      data: {
        actorId: actor.id,
        action: `WITHDRAWAL_${body.decision}`,
        target: id,
        payload: body.reason ? { reason: body.reason } : undefined,
      },
    });
    return { ok: true };
  }

  @Get('ledger/transactions')
  async ledgerTransactions() {
    return this.prisma.ledgerTransaction.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { entries: { include: { account: { include: { asset: true } } } } },
    });
  }

  @Get('ledger/wallet-activity')
  async walletActivity() {
    return this.prisma.walletActivity.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { asset: { select: { symbol: true } }, user: { select: { username: true } } },
    });
  }

  @Get('ledger/orphans')
  async orphans() {
    return this.prisma.orphanDeposit.findMany({
      where: { resolved: false },
      include: { asset: { select: { symbol: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }
}
