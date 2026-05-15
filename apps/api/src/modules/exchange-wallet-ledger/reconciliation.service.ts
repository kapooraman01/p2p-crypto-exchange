import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { DepositStatus, WalletActivityDirection, WalletActivityKind, WalletActivityStatus } from '@prisma/client';
import { Decimal } from 'decimal.js';
import { PrismaService } from '../../common/prisma/prisma.service';
import { BLOCKCHAIN_SERVICE, BlockchainService } from '../blockchain/blockchain.types';
import { LedgerService } from './ledger.service';

export const RECONCILE_QUEUE = 'reconcile';

const DRIFT_TOLERANCE = new Decimal('0.000000000000000001'); // 1e-18

@Injectable()
export class ReconciliationService {
  private readonly logger = new Logger('Reconciliation');

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    @Inject(BLOCKCHAIN_SERVICE) private readonly chain: BlockchainService,
    @InjectQueue(RECONCILE_QUEUE) private readonly queue: Queue,
  ) {}

  async scheduleRecurring(): Promise<void> {
    await this.queue.add(
      'reconcile-all',
      {},
      {
        repeat: { every: 60_000 },
        jobId: 'reconcile-all',
        removeOnComplete: 100,
        removeOnFail: 100,
      },
    );
    this.logger.log('Recurring reconciliation scheduled every 60s.');
  }

  /** Reconcile a single asset: detect orphans, drift, and self-heal known deposits. */
  async runForAsset(assetId: string): Promise<void> {
    const asset = await this.prisma.asset.findUniqueOrThrow({ where: { id: assetId } });
    const inbound = await this.chain.listInboundSince(asset.symbol, Date.now() - 24 * 3600_000);
    for (const tx of inbound) {
      const existingDeposit = await this.prisma.deposit.findUnique({ where: { txHash: tx.txHash } });
      if (existingDeposit) continue;

      // Try to attribute to a user via their registered from-address.
      const registered = await this.prisma.userDepositAddress.findFirst({
        where: { assetId: asset.id, fromAddress: tx.fromAddress },
      });

      if (registered) {
        // Self-heal: create a confirmed deposit (will be picked up by deposit worker).
        await this.prisma.deposit.create({
          data: {
            userId: registered.userId,
            assetId: asset.id,
            txHash: tx.txHash,
            fromAddress: tx.fromAddress,
            amount: tx.amount.toFixed(),
            confirmations: tx.confirmations,
            status: tx.confirmations >= asset.minConfirmations ? DepositStatus.CONFIRMED : DepositStatus.PENDING,
          },
        });
        await this.ledger.recordActivity({
          userId: registered.userId,
          assetId: asset.id,
          kind: WalletActivityKind.RECONCILE_HEAL,
          status: WalletActivityStatus.SUCCEEDED,
          direction: WalletActivityDirection.INCOMING,
          amount: tx.amount,
          relatedEntityType: 'ChainTx',
          relatedEntityId: tx.txHash,
          metadata: { reason: 'Self-healed missing deposit row' },
        });
        this.logger.log(`Self-healed deposit row for user=${registered.userId} tx=${tx.txHash}`);
      } else {
        // Orphan: log if not already
        const orphan = await this.prisma.orphanDeposit.findUnique({ where: { txHash: tx.txHash } });
        if (orphan) continue;
        await this.prisma.orphanDeposit.create({
          data: {
            assetId: asset.id,
            txHash: tx.txHash,
            fromAddress: tx.fromAddress,
            amount: tx.amount.toFixed(),
          },
        });
        await this.ledger.recordActivity({
          userId: null,
          assetId: asset.id,
          kind: WalletActivityKind.RECONCILE_ORPHAN,
          status: WalletActivityStatus.SUCCEEDED,
          direction: WalletActivityDirection.INCOMING,
          amount: tx.amount,
          relatedEntityType: 'ChainTx',
          relatedEntityId: tx.txHash,
          metadata: { fromAddress: tx.fromAddress },
        });
        this.logger.warn(`Orphan inbound deposit recorded: ${tx.txHash} from=${tx.fromAddress}`);
      }
    }

    // Drift check: ledger hot-wallet balance vs on-chain.
    const onChain = await this.chain.getHotWalletBalance(asset.symbol);
    const ledger = await this.ledger.hotWalletLedgerBalance(asset.id);
    const drift = onChain.minus(ledger).abs();
    if (drift.gt(DRIFT_TOLERANCE)) {
      await this.ledger.recordActivity({
        userId: null,
        assetId: asset.id,
        kind: WalletActivityKind.RECONCILE_DRIFT,
        status: WalletActivityStatus.SUCCEEDED,
        direction: WalletActivityDirection.INTERNAL,
        amount: drift,
        metadata: { onChain: onChain.toFixed(), ledger: ledger.toFixed() },
      });
      this.logger.warn(
        `DRIFT detected for ${asset.symbol}: onChain=${onChain.toFixed()} ledger=${ledger.toFixed()}`,
      );
    }
  }
}
