import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { AdStatus, OrderStatus, Prisma } from '@prisma/client';
import { Decimal } from 'decimal.js';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AdsService } from '../ads/ads.service';
import { EscrowService } from '../escrow/escrow.service';
import { FeeService } from '../fees/fee.service';
import { TransactionValidationService } from '../transaction-validation/transaction-validation.service';
import { EnvService } from '../../common/config/env.service';
import { ORDER_TIMER_QUEUE, OrderTimerKind } from './orders.queues';
import { CreateOrderDto } from './orders.dto';

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ads: AdsService,
    private readonly escrow: EscrowService,
    private readonly fees: FeeService,
    private readonly validation: TransactionValidationService,
    private readonly env: EnvService,
    @InjectQueue(ORDER_TIMER_QUEUE) private readonly timerQueue: Queue,
  ) {}

  // ---------- Create ----------
  async create(userId: string, dto: CreateOrderDto) {
    await this.validation.assertUserCanTrade(userId);
    const cap = this.env.get('MAX_OPEN_ORDERS_PER_USER');
    await this.validation.assertWithinConcurrentOrderCap(userId, cap);

    const ad = await this.prisma.ad.findUnique({
      where: { id: dto.adId },
      include: { paymentMethods: true, asset: true },
    });
    if (!ad) throw new NotFoundException('Ad not found');
    if (ad.status !== AdStatus.ACTIVE) {
      throw new BadRequestException({ message: 'Ad is not active', reasonCode: 'AD_NOT_ACTIVE' });
    }
    if (ad.userId === userId) {
      throw new BadRequestException({ message: 'You cannot order on your own ad', reasonCode: 'SELF_ORDER' });
    }

    const fiatAmount = new Decimal(dto.fiatAmount);
    await this.ads.assertOrderAmountAllowed(ad.id, fiatAmount);

    const price = new Decimal(ad.pricePerUnit.toString());
    const cryptoAmount = fiatAmount.div(price);

    const available = new Decimal(ad.availableAmount.toString());
    if (cryptoAmount.gt(available)) {
      throw new BadRequestException({
        message: 'Order exceeds available amount on this ad',
        reasonCode: 'AD_INSUFFICIENT',
      });
    }

    // Identify buyer / seller
    let buyerId: string;
    let sellerId: string;
    if (ad.kind === 'SELL') {
      sellerId = ad.userId;
      buyerId = userId;
    } else {
      // BUY ad: the ad poster wants to buy crypto; the taker (this user) sells.
      buyerId = ad.userId;
      sellerId = userId;
    }

    // Resolve payment method on the ad: use specified or pick first.
    let paymentMethodId = dto.paymentMethodId ?? null;
    if (paymentMethodId) {
      const valid = ad.paymentMethods.some((pm) => pm.paymentMethodId === paymentMethodId);
      if (!valid) {
        throw new BadRequestException({
          message: 'Selected payment method is not offered by this ad',
          reasonCode: 'PAYMENT_METHOD_INVALID',
        });
      }
    } else if (ad.paymentMethods.length > 0) {
      paymentMethodId = ad.paymentMethods[0].paymentMethodId;
    }

    // For SELL ads, the ad's seller has already escrowed totalAmount up-front.
    // We just reserve the slice by decrementing availableAmount.
    // For BUY ads, the order's seller (the taker) must escrow cryptoAmount NOW.
    const expiresAt = new Date(Date.now() + this.env.get('ORDER_BUYER_PAY_TIMEOUT_MS'));

    const order = await this.prisma.$transaction(async (tx) => {
      // Race-safe decrement of ad.availableAmount
      const updated = await tx.ad.update({
        where: { id: ad.id },
        data: { availableAmount: { decrement: cryptoAmount.toFixed() as any } },
      });
      if (new Decimal(updated.availableAmount.toString()).lt(0)) {
        throw new BadRequestException({
          message: 'Race lost: ad ran out of available amount',
          reasonCode: 'AD_INSUFFICIENT',
        });
      }
      const created = await tx.order.create({
        data: {
          adId: ad.id,
          buyerId,
          sellerId,
          assetId: ad.assetId,
          cryptoAmount: cryptoAmount.toFixed(),
          fiatAmount: fiatAmount.toFixed(),
          fiatCurrency: ad.fiatCurrency,
          pricePerUnit: ad.pricePerUnit,
          paymentMethodId,
          status: OrderStatus.CREATED,
          expiresAt,
        },
      });
      return created;
    });

    if (ad.kind === 'BUY') {
      // Taker (seller) must have enough crypto and now lock it.
      await this.validation.assertHasAvailable(sellerId, ad.assetId, cryptoAmount);
      await this.escrow.lock(
        sellerId,
        ad.assetId,
        cryptoAmount,
        `order.escrow_lock.${order.id}`,
      );
    }
    // SELL ads were already escrowed at ad-create time, so nothing to do here.

    // Buyer-pay timeout timer
    await this.scheduleTimer(order.id, 'BUYER_PAY_TIMEOUT', this.env.get('ORDER_BUYER_PAY_TIMEOUT_MS'));

    return order;
  }

  // ---------- Accept (seller) ----------
  async accept(orderId: string, actorId: string) {
    const order = await this.findOrThrow(orderId);
    if (order.sellerId !== actorId) {
      throw new ForbiddenException({ message: 'Only the seller can accept', reasonCode: 'NOT_SELLER' });
    }
    this.validation.assertOrderTransition(order.status, OrderStatus.ACCEPTED);
    return this.prisma.order.update({
      where: { id: orderId },
      data: { status: OrderStatus.ACCEPTED, acceptedAt: new Date() },
    });
  }

  // ---------- Mark paid (buyer) ----------
  async markPaid(orderId: string, actorId: string, proofKey: string | null) {
    const order = await this.findOrThrow(orderId);
    if (order.buyerId !== actorId) {
      throw new ForbiddenException({ message: 'Only the buyer can mark paid', reasonCode: 'NOT_BUYER' });
    }
    this.validation.assertOrderTransition(order.status, OrderStatus.PAID);
    const updated = await this.prisma.order.update({
      where: { id: orderId },
      data: {
        status: OrderStatus.PAID,
        paidAt: new Date(),
        proofKey: proofKey || order.proofKey,
      },
    });
    await this.scheduleTimer(
      orderId,
      'SELLER_RELEASE_TIMEOUT',
      this.env.get('ORDER_SELLER_RELEASE_TIMEOUT_MS'),
    );
    return updated;
  }

  // ---------- Release (seller) ----------
  async release(orderId: string, actorId: string) {
    const order = await this.findOrThrow(orderId);
    if (order.sellerId !== actorId) {
      throw new ForbiddenException({ message: 'Only the seller can release', reasonCode: 'NOT_SELLER' });
    }
    this.validation.assertOrderTransition(order.status, OrderStatus.COMPLETED);
    await this.doRelease(order.id);
    return this.findOrThrow(orderId);
  }

  // ---------- Cancel ----------
  async cancel(orderId: string, actorId: string, reason?: string) {
    const order = await this.findOrThrow(orderId);
    if (order.buyerId !== actorId && order.sellerId !== actorId) {
      throw new ForbiddenException({ message: 'Not your order', reasonCode: 'NOT_PARTY' });
    }
    // Only allowed in CREATED state (per the state machine table).
    this.validation.assertOrderTransition(order.status, OrderStatus.CANCELLED);
    await this.doCancel(order.id, reason ?? 'Cancelled by user');
    return this.findOrThrow(orderId);
  }

  // ---------- Internal: release / refund / cancel paths ----------
  async doRelease(orderId: string): Promise<void> {
    const order = await this.findOrThrow(orderId);
    const fee = this.fees.computeOrderFee({
      cryptoAmount: new Decimal(order.cryptoAmount.toString()),
      buyerIsTaker: order.ad.kind === 'SELL',
    });
    await this.escrow.releaseToBuyer({
      sellerId: order.sellerId,
      buyerId: order.buyerId,
      assetId: order.assetId,
      amount: new Decimal(order.cryptoAmount.toString()),
      feeAmount: fee,
      idempotencyKey: `order.release.${order.id}`,
    });
    await this.prisma.order.update({
      where: { id: order.id },
      data: { status: OrderStatus.COMPLETED, releasedAt: new Date() },
    });
    await this.notify(order.buyerId, 'ORDER_RELEASED', { orderId: order.id });
    await this.notify(order.sellerId, 'ORDER_RELEASED', { orderId: order.id });
  }

  async doCancel(orderId: string, reason: string): Promise<void> {
    const order = await this.findOrThrow(orderId);
    // BUY ad → taker (seller) escrowed at order time; refund taker.
    // SELL ad → seller escrowed at ad time; the *order slice* must return to ad availableAmount.
    if (order.ad.kind === 'BUY') {
      await this.escrow.refundToSeller(
        order.sellerId,
        order.assetId,
        new Decimal(order.cryptoAmount.toString()),
        `order.refund.${order.id}`,
      );
    } else {
      // SELL ad: bump availableAmount back up on the ad.
      await this.prisma.ad.update({
        where: { id: order.adId },
        data: { availableAmount: { increment: new Decimal(order.cryptoAmount.toString()).toFixed() as any } },
      });
    }
    await this.prisma.order.update({
      where: { id: order.id },
      data: { status: OrderStatus.CANCELLED, cancelledAt: new Date() },
    });
    await this.notify(order.buyerId, 'ORDER_CANCELLED', { orderId: order.id, reason });
    await this.notify(order.sellerId, 'ORDER_CANCELLED', { orderId: order.id, reason });
  }

  // ---------- BullMQ timer callbacks ----------
  async onTimerFired(orderId: string, kind: OrderTimerKind): Promise<void> {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: { ad: true } });
    if (!order) return;
    if (kind === 'BUYER_PAY_TIMEOUT' && order.status === OrderStatus.CREATED) {
      // Buyer didn't pay in time → auto-cancel.
      await this.doCancel(orderId, 'Buyer pay timeout');
    } else if (kind === 'BUYER_PAY_TIMEOUT' && order.status === OrderStatus.ACCEPTED) {
      // Accepted but not marked paid → also auto-cancel, refund.
      await this.doCancel(orderId, 'Buyer did not mark paid in time');
    } else if (kind === 'SELLER_RELEASE_TIMEOUT' && order.status === OrderStatus.PAID) {
      // Seller did not release → flip to DISPUTED and auto-create dispute row.
      await this.prisma.$transaction(async (tx) => {
        await tx.order.update({
          where: { id: orderId },
          data: { status: OrderStatus.DISPUTED },
        });
        const existing = await tx.dispute.findUnique({ where: { orderId } });
        if (!existing) {
          await tx.dispute.create({
            data: {
              orderId,
              openedById: order.buyerId,
              reason: 'Auto-opened: seller did not release in time',
            },
          });
        }
      });
      this.logger.warn(`Order ${orderId} auto-disputed: seller did not release in time`);
      await this.notify(order.buyerId, 'ORDER_DISPUTED', { orderId, reason: 'Seller release timeout' });
      await this.notify(order.sellerId, 'ORDER_DISPUTED', { orderId, reason: 'Seller release timeout' });
    }
  }

  // ---------- Read ----------
  async listForUser(userId: string, opts?: { status?: OrderStatus }) {
    const where: Prisma.OrderWhereInput = {
      OR: [{ buyerId: userId }, { sellerId: userId }],
    };
    if (opts?.status) where.status = opts.status;
    return this.prisma.order.findMany({
      where,
      include: {
        asset: true,
        buyer: { select: { id: true, username: true, displayName: true } },
        seller: { select: { id: true, username: true, displayName: true } },
        ad: { select: { id: true, kind: true, pricePerUnit: true, fiatCurrency: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async getWithAccess(orderId: string, userId: string, role: 'USER' | 'ADMIN') {
    const order = await this.findOrThrow(orderId);
    if (role !== 'ADMIN' && order.buyerId !== userId && order.sellerId !== userId) {
      throw new ForbiddenException({ message: 'Not your order', reasonCode: 'NOT_PARTY' });
    }
    return order;
  }

  // ---------- Helpers ----------
  private async findOrThrow(id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        ad: true,
        asset: true,
        buyer: { select: { id: true, username: true, displayName: true } },
        seller: { select: { id: true, username: true, displayName: true } },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  private async scheduleTimer(orderId: string, kind: OrderTimerKind, delayMs: number) {
    await this.timerQueue.add(
      kind,
      { orderId, kind },
      {
        delay: delayMs,
        jobId: `${orderId}_${kind}`,
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
  }

  private async notify(userId: string, kind: any, payload: any) {
    await this.prisma.notification.create({ data: { userId, kind, payload } });
  }
}
