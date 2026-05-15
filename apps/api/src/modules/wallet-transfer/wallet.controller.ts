import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { Decimal } from 'decimal.js';
import { DepositsService } from './deposits.service';
import { WithdrawalsService } from './withdrawals.service';
import { LedgerService } from '../exchange-wallet-ledger/ledger.service';
import { ZodBody } from '../../common/pipes/zod-body.pipe';
import { CurrentUser, AuthUser } from '../../common/auth/current-user.decorator';
import { PrismaService } from '../../common/prisma/prisma.service';

const RegisterFromSchema = z.object({
  assetSymbol: z.string().min(1),
  fromAddress: z.string().min(8).max(128),
});

const SubmitTxSchema = z.object({
  assetSymbol: z.string().min(1),
  txHash: z.string().regex(/^0x[a-fA-F0-9]{64}$/, 'Expected 32-byte hex hash'),
});

const SimulateDepositSchema = z.object({
  assetSymbol: z.string().min(1),
  amount: z.string().regex(/^\d+(\.\d+)?$/, 'Decimal string required'),
});

const WithdrawSchema = z.object({
  assetSymbol: z.string().min(1),
  toAddress: z.string().min(8).max(128),
  amount: z.string().regex(/^\d+(\.\d+)?$/),
  totpCode: z.string().regex(/^\d{6}$/),
});

@Controller('wallet')
export class WalletController {
  constructor(
    private readonly deposits: DepositsService,
    private readonly withdrawals: WithdrawalsService,
    private readonly ledger: LedgerService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('balances')
  balances(@CurrentUser() user: AuthUser) {
    return this.ledger.userBalances(user.id);
  }

  @Get('activity')
  async activity(@CurrentUser() user: AuthUser) {
    const rows = await this.prisma.walletActivity.findMany({
      where: { userId: user.id },
      include: { asset: { select: { symbol: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      status: r.status,
      direction: r.direction,
      amount: r.amount.toString(),
      asset: r.asset.symbol,
      createdAt: r.createdAt.toISOString(),
      relatedEntityType: r.relatedEntityType,
      relatedEntityId: r.relatedEntityId,
      rejectionReason: r.rejectionReason,
    }));
  }

  @Get('deposits')
  listDeposits(@CurrentUser() user: AuthUser) {
    return this.deposits.listForUser(user.id);
  }

  @Get('withdrawals')
  listWithdrawals(@CurrentUser() user: AuthUser) {
    return this.withdrawals.listForUser(user.id);
  }

  @Get('deposit-address/:assetSymbol')
  async getDepositAddress(
    @CurrentUser() user: AuthUser,
    @Param('assetSymbol') assetSymbol: string,
  ) {
    const asset = await this.prisma.asset.findUniqueOrThrow({ where: { symbol: assetSymbol } });
    const hot = await this.prisma.hotWalletAddress.findFirst({ where: { chain: asset.chain } });
    const userFrom = await this.prisma.userDepositAddress.findUnique({
      where: { userId_assetId: { userId: user.id, assetId: asset.id } },
    });
    return {
      exchangeHotAddress: hot?.address ?? null,
      yourRegisteredFromAddress: userFrom?.fromAddress ?? null,
      verified: userFrom?.verified ?? false,
    };
  }

  @Post('deposits/register-from-address')
  registerFrom(
    @CurrentUser() user: AuthUser,
    @Body(ZodBody(RegisterFromSchema)) body: any,
  ) {
    return this.deposits.registerFromAddress(user.id, body.assetSymbol, body.fromAddress);
  }

  @Post('deposits/submit')
  submitTx(@CurrentUser() user: AuthUser, @Body(ZodBody(SubmitTxSchema)) body: any) {
    return this.deposits.submitTxHash(user.id, body.assetSymbol, body.txHash);
  }

  @Post('deposits/simulate')
  simulateDeposit(
    @CurrentUser() user: AuthUser,
    @Body(ZodBody(SimulateDepositSchema)) body: any,
  ) {
    return this.deposits.simulateDepositForDev(user.id, body.assetSymbol, new Decimal(body.amount));
  }

  @Post('withdrawals')
  withdraw(@CurrentUser() user: AuthUser, @Body(ZodBody(WithdrawSchema)) body: any) {
    return this.withdrawals.request({
      userId: user.id,
      assetSymbol: body.assetSymbol,
      toAddress: body.toAddress,
      amount: new Decimal(body.amount),
      totpCode: body.totpCode,
    });
  }
}
