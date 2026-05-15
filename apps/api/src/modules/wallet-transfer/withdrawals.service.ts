import { BadRequestException, ForbiddenException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { Decimal } from 'decimal.js';
import {
  AccountKind,
  LedgerTransactionKind,
  WalletActivityDirection,
  WalletActivityKind,
  WalletActivityStatus,
  WithdrawalStatus,
} from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { LedgerService } from '../exchange-wallet-ledger/ledger.service';
import { AccountService } from '../exchange-wallet-ledger/account.service';
import { BLOCKCHAIN_SERVICE, BlockchainService } from '../blockchain/blockchain.types';
import { TransactionValidationService } from '../transaction-validation/transaction-validation.service';
import { TotpService } from '../auth/totp.service';
import { WITHDRAWAL_BROADCAST_QUEUE, WITHDRAWAL_CONFIRM_QUEUE } from './wallet-transfer.queues';

@Injectable()
export class WithdrawalsService {
  private readonly logger = new Logger('WithdrawalsService');

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly accounts: AccountService,
    private readonly validation: TransactionValidationService,
    private readonly totp: TotpService,
    @Inject(BLOCKCHAIN_SERVICE) private readonly chain: BlockchainService,
    @InjectQueue(WITHDRAWAL_BROADCAST_QUEUE) private readonly broadcastQueue: Queue,
    @InjectQueue(WITHDRAWAL_CONFIRM_QUEUE) private readonly confirmQueue: Queue,
  ) {}

  async request(input: {
    userId: string;
    assetSymbol: string;
    toAddress: string;
    amount: Decimal;
    totpCode: string;
  }) {
    await this.validation.assertUserCanTrade(input.userId);
    const asset = await this.validation.assertAssetActive(input.assetSymbol);
    await this.totp.requireValidCode(input.userId, input.totpCode);
    if (input.amount.lte(0)) {
      throw new BadRequestException({ message: 'Amount must be positive', reasonCode: 'AMOUNT_INVALID' });
    }
    await this.validation.assertHasAvailable(input.userId, asset.id, input.amount);

    const userAvailable = await this.accounts.getOrCreate(
      { kind: 'USER', userId: input.userId },
      asset.id,
      AccountKind.AVAILABLE,
    );
    const userPending = await this.accounts.getOrCreate(
      { kind: 'USER', userId: input.userId },
      asset.id,
      AccountKind.WITHDRAWAL_PENDING,
    );

    const withdrawal = await this.prisma.$transaction(async (tx) => {
      const w = await tx.withdrawal.create({
        data: {
          userId: input.userId,
          assetId: asset.id,
          toAddress: input.toAddress,
          amount: input.amount.toFixed(),
          status: WithdrawalStatus.REQUESTED,
        },
      });
      return w;
    });
    // USER.AVAILABLE goes DOWN (debit liability → +amount), USER.WITHDRAWAL_PENDING goes UP (credit → -amount)
    const ledgerTx = await this.ledger.post({
      kind: LedgerTransactionKind.WITHDRAWAL_PENDING,
      idempotencyKey: `withdrawal.lock.${withdrawal.id}`,
      metadata: { withdrawalId: withdrawal.id },
      entries: [
        { accountId: userAvailable.id, amount: input.amount },
        { accountId: userPending.id, amount: input.amount.negated() },
      ],
    });
    await this.ledger.recordActivity({
      userId: input.userId,
      assetId: asset.id,
      kind: WalletActivityKind.WITHDRAWAL_REQUESTED,
      status: WalletActivityStatus.SUCCEEDED,
      direction: WalletActivityDirection.OUTGOING,
      amount: input.amount,
      relatedEntityType: 'Withdrawal',
      relatedEntityId: withdrawal.id,
      ledgerTransactionId: ledgerTx.id,
    });
    return withdrawal;
  }

  async listForUser(userId: string) {
    return this.prisma.withdrawal.findMany({
      where: { userId },
      include: { asset: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  // ---------- Admin queue ----------
  async listPending() {
    return this.prisma.withdrawal.findMany({
      where: { status: WithdrawalStatus.REQUESTED },
      include: { asset: true, user: { select: { id: true, username: true, email: true } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  async approve(withdrawalId: string, adminId: string) {
    const w = await this.prisma.withdrawal.findUnique({ where: { id: withdrawalId } });
    if (!w) throw new NotFoundException('Withdrawal not found');
    if (w.status !== WithdrawalStatus.REQUESTED) {
      throw new BadRequestException({ message: 'Withdrawal not in REQUESTED state', reasonCode: 'BAD_STATE' });
    }
    await this.prisma.withdrawal.update({
      where: { id: withdrawalId },
      data: { status: WithdrawalStatus.APPROVED, approvedById: adminId },
    });
    await this.ledger.recordActivity({
      userId: w.userId,
      assetId: w.assetId,
      kind: WalletActivityKind.WITHDRAWAL_APPROVED,
      status: WalletActivityStatus.SUCCEEDED,
      direction: WalletActivityDirection.OUTGOING,
      amount: new Decimal(w.amount.toString()),
      relatedEntityType: 'Withdrawal',
      relatedEntityId: w.id,
      metadata: { adminId },
    });
    await this.broadcastQueue.add(
      'broadcast',
      { withdrawalId },
      { attempts: 10, backoff: { type: 'fixed', delay: 5_000 }, removeOnComplete: 200 },
    );
    return { ok: true };
  }

  async reject(withdrawalId: string, adminId: string, reason: string) {
    const w = await this.prisma.withdrawal.findUnique({ where: { id: withdrawalId } });
    if (!w) throw new NotFoundException('Withdrawal not found');
    if (w.status !== WithdrawalStatus.REQUESTED) {
      throw new BadRequestException({ message: 'Cannot reject in current state', reasonCode: 'BAD_STATE' });
    }
    const asset = await this.prisma.asset.findUniqueOrThrow({ where: { id: w.assetId } });
    const userAvailable = await this.accounts.getOrCreate(
      { kind: 'USER', userId: w.userId },
      asset.id,
      AccountKind.AVAILABLE,
    );
    const userPending = await this.accounts.getOrCreate(
      { kind: 'USER', userId: w.userId },
      asset.id,
      AccountKind.WITHDRAWAL_PENDING,
    );
    const amount = new Decimal(w.amount.toString());
    // Reverse the lock: USER.PENDING goes back to USER.AVAILABLE
    const ledgerTx = await this.ledger.post({
      kind: LedgerTransactionKind.WITHDRAWAL_REVERSAL,
      idempotencyKey: `withdrawal.reverse.${w.id}`,
      metadata: { withdrawalId: w.id, reason },
      entries: [
        { accountId: userPending.id, amount: amount },
        { accountId: userAvailable.id, amount: amount.negated() },
      ],
    });
    await this.prisma.withdrawal.update({
      where: { id: w.id },
      data: {
        status: WithdrawalStatus.REJECTED,
        rejectionReason: reason,
        approvedById: adminId,
      },
    });
    await this.ledger.recordActivity({
      userId: w.userId,
      assetId: w.assetId,
      kind: WalletActivityKind.WITHDRAWAL_REJECTED,
      status: WalletActivityStatus.REJECTED,
      direction: WalletActivityDirection.OUTGOING,
      amount,
      relatedEntityType: 'Withdrawal',
      relatedEntityId: w.id,
      ledgerTransactionId: ledgerTx.id,
      rejectionReason: reason,
      metadata: { adminId },
    });
  }

  // ---------- Worker entrypoints ----------
  async processBroadcast(withdrawalId: string): Promise<{ done: boolean }> {
    const w = await this.prisma.withdrawal.findUnique({
      where: { id: withdrawalId },
      include: { asset: true },
    });
    if (!w) throw new Error('Withdrawal not found');
    if (w.status !== WithdrawalStatus.APPROVED) {
      this.logger.warn(`Withdrawal ${withdrawalId} not approved (state=${w.status}); skipping broadcast.`);
      return { done: true };
    }
    try {
      const { txHash } = await this.chain.broadcastWithdrawal({
        assetSymbol: w.asset.symbol,
        toAddress: w.toAddress,
        amount: new Decimal(w.amount.toString()),
      });
      await this.prisma.withdrawal.update({
        where: { id: w.id },
        data: { status: WithdrawalStatus.BROADCAST, txHash },
      });
      await this.ledger.recordActivity({
        userId: w.userId,
        assetId: w.assetId,
        kind: WalletActivityKind.WITHDRAWAL_BROADCAST,
        status: WalletActivityStatus.SUCCEEDED,
        direction: WalletActivityDirection.OUTGOING,
        amount: new Decimal(w.amount.toString()),
        relatedEntityType: 'Withdrawal',
        relatedEntityId: w.id,
        metadata: { txHash },
      });
      await this.confirmQueue.add(
        'confirm',
        { withdrawalId: w.id },
        { attempts: 50, backoff: { type: 'fixed', delay: 5_000 }, removeOnComplete: 200 },
      );
      return { done: true };
    } catch (err) {
      this.logger.error(`Broadcast failed for ${withdrawalId}: ${(err as Error).message}`);
      await this.ledger.recordActivity({
        userId: w.userId,
        assetId: w.assetId,
        kind: WalletActivityKind.WITHDRAWAL_BROADCAST,
        status: WalletActivityStatus.FAILED,
        direction: WalletActivityDirection.OUTGOING,
        amount: new Decimal(w.amount.toString()),
        relatedEntityType: 'Withdrawal',
        relatedEntityId: w.id,
        rejectionReason: (err as Error).message,
      });
      throw err;
    }
  }

  async processConfirm(withdrawalId: string): Promise<{ done: boolean }> {
    const w = await this.prisma.withdrawal.findUnique({
      where: { id: withdrawalId },
      include: { asset: true },
    });
    if (!w) throw new Error('Withdrawal not found');
    if (w.status === WithdrawalStatus.CONFIRMED) return { done: true };
    if (w.status !== WithdrawalStatus.BROADCAST || !w.txHash) {
      return { done: true };
    }
    const confirmations = await this.chain.getConfirmations(w.asset.symbol, w.txHash);
    if (confirmations < w.asset.minConfirmations) return { done: false };

    const userPending = await this.accounts.getOrCreate(
      { kind: 'USER', userId: w.userId },
      w.assetId,
      AccountKind.WITHDRAWAL_PENDING,
    );
    const hotWalletAcct = await this.accounts.getOrCreate(
      { kind: 'HOT_WALLET' },
      w.assetId,
      AccountKind.BALANCE,
    );
    const amount = new Decimal(w.amount.toString());
    // Settle: clear USER.WITHDRAWAL_PENDING (debit liability +X), reduce HOT_WALLET (-X)
    const ledgerTx = await this.ledger.post({
      kind: LedgerTransactionKind.WITHDRAWAL,
      idempotencyKey: `withdrawal.confirmed.${w.id}`,
      metadata: { withdrawalId: w.id, txHash: w.txHash },
      entries: [
        { accountId: userPending.id, amount: amount },
        { accountId: hotWalletAcct.id, amount: amount.negated() },
      ],
    });
    await this.prisma.withdrawal.update({
      where: { id: w.id },
      data: { status: WithdrawalStatus.CONFIRMED },
    });
    await this.ledger.recordActivity({
      userId: w.userId,
      assetId: w.assetId,
      kind: WalletActivityKind.WITHDRAWAL_CONFIRMED,
      status: WalletActivityStatus.SUCCEEDED,
      direction: WalletActivityDirection.OUTGOING,
      amount,
      relatedEntityType: 'Withdrawal',
      relatedEntityId: w.id,
      ledgerTransactionId: ledgerTx.id,
    });
    await this.prisma.notification.create({
      data: {
        userId: w.userId,
        kind: 'WITHDRAWAL_CONFIRMED',
        payload: { withdrawalId: w.id, txHash: w.txHash, amount: amount.toFixed() },
      },
    });
    return { done: true };
  }
}
