import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { Decimal } from 'decimal.js';
import {
  AccountKind,
  DepositStatus,
  LedgerTransactionKind,
  WalletActivityDirection,
  WalletActivityKind,
  WalletActivityStatus,
} from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { LedgerService } from '../exchange-wallet-ledger/ledger.service';
import { AccountService } from '../exchange-wallet-ledger/account.service';
import { BLOCKCHAIN_SERVICE, BlockchainService } from '../blockchain/blockchain.types';
import { TransactionValidationService } from '../transaction-validation/transaction-validation.service';
import { MockChainProvider } from '../blockchain/mock-chain.provider';
import { DEPOSIT_CONFIRM_QUEUE } from './wallet-transfer.queues';

@Injectable()
export class DepositsService {
  private readonly logger = new Logger('DepositsService');

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly accounts: AccountService,
    private readonly validation: TransactionValidationService,
    @Inject(BLOCKCHAIN_SERVICE) private readonly chain: BlockchainService,
    private readonly mockChain: MockChainProvider,
    @InjectQueue(DEPOSIT_CONFIRM_QUEUE) private readonly queue: Queue,
  ) {}

  async registerFromAddress(userId: string, assetSymbol: string, fromAddress: string) {
    await this.validation.assertUserCanTrade(userId);
    const asset = await this.validation.assertAssetActive(assetSymbol);
    return this.prisma.userDepositAddress.upsert({
      where: { userId_assetId: { userId, assetId: asset.id } },
      create: {
        userId,
        assetId: asset.id,
        fromAddress: fromAddress.toLowerCase(),
        verified: false,
      },
      update: { fromAddress: fromAddress.toLowerCase(), verified: false },
    });
  }

  async submitTxHash(userId: string, assetSymbol: string, txHash: string) {
    await this.validation.assertUserCanTrade(userId);
    const asset = await this.validation.assertAssetActive(assetSymbol);
    const registered = await this.prisma.userDepositAddress.findUnique({
      where: { userId_assetId: { userId, assetId: asset.id } },
    });
    if (!registered) {
      throw new BadRequestException({
        message: 'Register your from-address first',
        reasonCode: 'FROM_ADDRESS_NOT_REGISTERED',
      });
    }
    const existing = await this.prisma.deposit.findUnique({ where: { txHash } });
    if (existing) {
      if (existing.userId !== userId) {
        throw new BadRequestException({
          message: 'This transaction is already attributed to a different user',
          reasonCode: 'DEPOSIT_TX_TAKEN',
        });
      }
      return existing;
    }

    const onChain = await this.chain.getTransaction(assetSymbol, txHash);
    if (!onChain) {
      throw new NotFoundException({
        message: 'Transaction not found on chain (yet)',
        reasonCode: 'TX_NOT_FOUND',
      });
    }
    if (onChain.fromAddress.toLowerCase() !== registered.fromAddress) {
      throw new BadRequestException({
        message: `TX from-address does not match your registered address`,
        reasonCode: 'FROM_ADDRESS_MISMATCH',
      });
    }

    const deposit = await this.prisma.deposit.create({
      data: {
        userId,
        assetId: asset.id,
        txHash,
        fromAddress: onChain.fromAddress,
        amount: onChain.amount.toFixed(),
        confirmations: onChain.confirmations,
        status:
          onChain.confirmations >= asset.minConfirmations ? DepositStatus.PENDING : DepositStatus.PENDING,
      },
    });

    await this.ledger.recordActivity({
      userId,
      assetId: asset.id,
      kind: WalletActivityKind.DEPOSIT_SUBMITTED,
      status: WalletActivityStatus.PENDING,
      direction: WalletActivityDirection.INCOMING,
      amount: onChain.amount,
      relatedEntityType: 'Deposit',
      relatedEntityId: deposit.id,
    });

    await this.queue.add(
      'confirm',
      { depositId: deposit.id },
      { attempts: 50, backoff: { type: 'fixed', delay: 5_000 }, removeOnComplete: 200 },
    );
    return deposit;
  }

  async listForUser(userId: string) {
    return this.prisma.deposit.findMany({
      where: { userId },
      include: { asset: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  // ---------- Dev helper: simulate a deposit ----------
  async simulateDepositForDev(
    userId: string,
    assetSymbol: string,
    amount: Decimal,
  ): Promise<{ txHash: string }> {
    await this.validation.assertUserCanTrade(userId);
    await this.validation.assertAssetActive(assetSymbol);
    const asset = await this.prisma.asset.findUniqueOrThrow({ where: { symbol: assetSymbol } });
    const registered = await this.prisma.userDepositAddress.findUnique({
      where: { userId_assetId: { userId, assetId: asset.id } },
    });
    if (!registered) {
      throw new BadRequestException({
        message: 'Register a deposit from-address first',
        reasonCode: 'FROM_ADDRESS_NOT_REGISTERED',
      });
    }
    const { txHash } = await this.mockChain.simulateInboundDeposit({
      assetSymbol,
      fromAddress: registered.fromAddress,
      amount,
    });
    await this.submitTxHash(userId, assetSymbol, txHash);
    return { txHash };
  }

  /**
   * Worker entrypoint. Returns `done` when the deposit either reaches CONFIRMED
   * with ledger entries, or is REJECTED. Workers should re-enqueue when `done` is
   * false.
   */
  async processPendingConfirmation(depositId: string): Promise<{ done: boolean }> {
    const deposit = await this.prisma.deposit.findUnique({
      where: { id: depositId },
      include: { asset: true },
    });
    if (!deposit) throw new Error(`No deposit ${depositId}`);
    if (deposit.status !== DepositStatus.PENDING) {
      return { done: true };
    }

    const onChain = await this.chain.getTransaction(deposit.asset.symbol, deposit.txHash);
    if (!onChain) {
      this.logger.warn(`Deposit ${depositId} not yet seen on chain`);
      return { done: false };
    }
    const updated = await this.prisma.deposit.update({
      where: { id: depositId },
      data: { confirmations: onChain.confirmations },
    });
    if (updated.confirmations < deposit.asset.minConfirmations) {
      return { done: false };
    }

    // Confirm + post ledger entry idempotently.
    const idempotencyKey = `deposit.confirmed.${deposit.id}`;
    const userAvailable = await this.accounts.getOrCreate(
      { kind: 'USER', userId: deposit.userId },
      deposit.assetId,
      AccountKind.AVAILABLE,
    );
    const hotWalletAcct = await this.accounts.getOrCreate(
      { kind: 'HOT_WALLET' },
      deposit.assetId,
      AccountKind.BALANCE,
    );
    const amount = new Decimal(deposit.amount.toString());

    // Double-entry: debit HOT_WALLET (asset up), credit USER.AVAILABLE (liability up).
    // Convention: asset accounts store positive; liability accounts store negative.
    const ledgerTx = await this.ledger.post({
      kind: LedgerTransactionKind.DEPOSIT,
      idempotencyKey,
      metadata: { depositId: deposit.id, txHash: deposit.txHash },
      entries: [
        { accountId: hotWalletAcct.id, amount: amount },               // +amount (debit asset)
        { accountId: userAvailable.id, amount: amount.negated() },     // -amount (credit liability)
      ],
    });

    await this.prisma.deposit.update({
      where: { id: depositId },
      data: { status: DepositStatus.CONFIRMED },
    });
    await this.ledger.recordActivity({
      userId: deposit.userId,
      assetId: deposit.assetId,
      kind: WalletActivityKind.DEPOSIT_CONFIRMED,
      status: WalletActivityStatus.SUCCEEDED,
      direction: WalletActivityDirection.INCOMING,
      amount,
      relatedEntityType: 'Deposit',
      relatedEntityId: deposit.id,
      ledgerTransactionId: ledgerTx.id,
    });
    await this.prisma.notification.create({
      data: {
        userId: deposit.userId,
        kind: 'DEPOSIT_CONFIRMED',
        payload: { depositId: deposit.id, txHash: deposit.txHash, amount: amount.toFixed() },
      },
    });
    this.logger.log(`Deposit ${deposit.id} confirmed (${amount.toFixed()} ${deposit.asset.symbol})`);
    return { done: true };
  }
}
