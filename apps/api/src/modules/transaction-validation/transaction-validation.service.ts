import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { AccountKind, AccountOwnerKind, KycStatus, OrderStatus } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { LedgerService } from '../exchange-wallet-ledger/ledger.service';

/**
 * TransactionValidationService is the single source of truth for "can this user
 * do this thing right now?" checks. Order- and wallet-flow services delegate
 * here for KYC/active checks, balance sufficiency, and state-machine guards.
 */
@Injectable()
export class TransactionValidationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
  ) {}

  // ---------- Preflight ----------

  async assertUserCanTrade(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { kyc: true },
    });
    if (!user) throw new NotFoundException('User not found');
    if (!user.isActive)
      throw new ForbiddenException({ message: 'Account is banned', reasonCode: 'USER_INACTIVE' });
    if (user.kyc?.status !== KycStatus.APPROVED)
      throw new ForbiddenException({
        message: 'KYC verification required',
        reasonCode: 'KYC_REQUIRED',
      });
  }

  async assertAssetActive(assetSymbol: string) {
    const asset = await this.prisma.asset.findUnique({ where: { symbol: assetSymbol } });
    if (!asset || !asset.isActive) {
      throw new BadRequestException({ message: 'Unknown or inactive asset', reasonCode: 'ASSET_INACTIVE' });
    }
    return asset;
  }

  // ---------- Balance checks ----------

  async getAvailableBalance(userId: string, assetId: string): Promise<Decimal> {
    return this.ledger.userAvailableBalance(userId, assetId);
  }

  async assertHasAvailable(userId: string, assetId: string, amount: Decimal): Promise<void> {
    const available = await this.getAvailableBalance(userId, assetId);
    if (available.lt(amount)) {
      throw new BadRequestException({
        message: `Insufficient balance (have ${available.toFixed()})`,
        reasonCode: 'INSUFFICIENT_BALANCE',
      });
    }
  }

  // ---------- Order state machine ----------

  assertOrderTransition(from: OrderStatus, to: OrderStatus): void {
    const allowed: Record<OrderStatus, OrderStatus[]> = {
      CREATED: [OrderStatus.ACCEPTED, OrderStatus.CANCELLED],
      ACCEPTED: [OrderStatus.PAID, OrderStatus.CANCELLED, OrderStatus.DISPUTED],
      PAID: [OrderStatus.COMPLETED, OrderStatus.DISPUTED],
      COMPLETED: [],
      CANCELLED: [],
      DISPUTED: [OrderStatus.COMPLETED, OrderStatus.CANCELLED],
    };
    if (!allowed[from]?.includes(to)) {
      throw new BadRequestException({
        message: `Cannot transition order from ${from} to ${to}`,
        reasonCode: 'INVALID_ORDER_TRANSITION',
      });
    }
  }

  // ---------- Concurrent-order cap ----------

  async assertWithinConcurrentOrderCap(userId: string, cap: number): Promise<void> {
    const open = await this.prisma.order.count({
      where: {
        OR: [
          { buyerId: userId, status: { in: [OrderStatus.CREATED, OrderStatus.ACCEPTED, OrderStatus.PAID, OrderStatus.DISPUTED] } },
          { sellerId: userId, status: { in: [OrderStatus.CREATED, OrderStatus.ACCEPTED, OrderStatus.PAID, OrderStatus.DISPUTED] } },
        ],
      },
    });
    if (open >= cap) {
      throw new BadRequestException({
        message: `You already have ${open} open orders (cap=${cap})`,
        reasonCode: 'OPEN_ORDER_CAP',
      });
    }
  }
}
