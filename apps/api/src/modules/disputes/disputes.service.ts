import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  DisputeResolution,
  NotificationKind,
  OrderStatus,
  Prisma,
  UserRole,
} from '@prisma/client';
import { Decimal } from 'decimal.js';
import { PrismaService } from '../../common/prisma/prisma.service';
import { EscrowService } from '../escrow/escrow.service';
import { FeeService } from '../fees/fee.service';
import { ChatService } from '../chat/chat.service';
import { ChatGateway } from '../chat/chat.gateway';

@Injectable()
export class DisputesService {
  private readonly logger = new Logger(DisputesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly escrow: EscrowService,
    private readonly fees: FeeService,
    private readonly chat: ChatService,
    private readonly gateway: ChatGateway,
  ) {}

  /** Open a dispute on an order. Only buyer or seller can call this. */
  async open(orderId: string, openedById: string, reason: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { ad: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.buyerId !== openedById && order.sellerId !== openedById) {
      throw new ForbiddenException({ message: 'Not your order', reasonCode: 'NOT_PARTY' });
    }
    const allowed: OrderStatus[] = [OrderStatus.ACCEPTED, OrderStatus.PAID];
    if (!allowed.includes(order.status)) {
      throw new BadRequestException({
        message: 'Order cannot be disputed in this state',
        reasonCode: 'INVALID_ORDER_STATE',
      });
    }
    const existing = await this.prisma.dispute.findUnique({ where: { orderId } });
    if (existing) return existing;

    const dispute = await this.prisma.$transaction(async (tx) => {
      const created = await tx.dispute.create({
        data: { orderId, openedById, reason },
      });
      await tx.order.update({
        where: { id: orderId },
        data: { status: OrderStatus.DISPUTED },
      });
      return created;
    });

    await this.notifyBoth(order, NotificationKind.ORDER_DISPUTED, { orderId, reason });
    this.logger.warn(`Dispute opened on order ${orderId} by ${openedById}: ${reason}`);
    return dispute;
  }

  /** Called automatically by the order timer if seller does not release. */
  async autoOpenForSellerTimeout(orderId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) return null;
    if (order.status !== OrderStatus.DISPUTED && order.status !== OrderStatus.PAID) return null;
    const existing = await this.prisma.dispute.findUnique({ where: { orderId } });
    if (existing) return existing;
    return this.prisma.dispute.create({
      data: {
        orderId,
        openedById: order.buyerId,
        reason: 'Auto-opened: seller did not release in time',
      },
    });
  }

  // ---------- Admin operations ----------
  async assign(disputeId: string, adminId: string, assignedToId: string) {
    await this.assertAdmin(adminId);
    await this.assertAdmin(assignedToId);
    return this.prisma.dispute.update({
      where: { id: disputeId },
      data: { assignedToId },
    });
  }

  async listAll(opts?: { resolution?: DisputeResolution }) {
    const where: Prisma.DisputeWhereInput = {};
    if (opts?.resolution) where.resolution = opts.resolution;
    return this.prisma.dispute.findMany({
      where,
      include: {
        order: {
          include: {
            buyer: { select: { id: true, username: true } },
            seller: { select: { id: true, username: true } },
            asset: { select: { symbol: true, decimals: true } },
          },
        },
        openedBy: { select: { id: true, username: true } },
        assignedTo: { select: { id: true, username: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async getById(disputeId: string) {
    const dispute = await this.prisma.dispute.findUnique({
      where: { id: disputeId },
      include: {
        order: {
          include: {
            ad: true,
            buyer: { select: { id: true, username: true } },
            seller: { select: { id: true, username: true } },
            asset: true,
          },
        },
        openedBy: { select: { id: true, username: true } },
        assignedTo: { select: { id: true, username: true } },
      },
    });
    if (!dispute) throw new NotFoundException('Dispute not found');
    return dispute;
  }

  async resolve(
    disputeId: string,
    adminId: string,
    resolution: 'RELEASED_TO_BUYER' | 'REFUNDED_TO_SELLER',
    notes?: string,
  ) {
    await this.assertAdmin(adminId);
    const dispute = await this.prisma.dispute.findUnique({
      where: { id: disputeId },
      include: { order: { include: { ad: true } } },
    });
    if (!dispute) throw new NotFoundException('Dispute not found');
    if (dispute.resolution !== DisputeResolution.UNRESOLVED) {
      throw new BadRequestException({
        message: 'Dispute already resolved',
        reasonCode: 'DISPUTE_RESOLVED',
      });
    }
    const order = dispute.order;
    if (order.status === OrderStatus.COMPLETED || order.status === OrderStatus.CANCELLED) {
      throw new BadRequestException({
        message: 'Order is already finalized',
        reasonCode: 'ORDER_FINAL',
      });
    }

    if (resolution === 'RELEASED_TO_BUYER') {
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
        idempotencyKey: `dispute.release.${dispute.id}`,
      });
      await this.prisma.order.update({
        where: { id: order.id },
        data: { status: OrderStatus.COMPLETED, releasedAt: new Date() },
      });
    } else {
      // RefundedToSeller — only meaningful for orders that actually escrowed
      // at order-time (BUY ad case). For SELL ad we just bump availableAmount.
      if (order.ad.kind === 'BUY') {
        await this.escrow.refundToSeller(
          order.sellerId,
          order.assetId,
          new Decimal(order.cryptoAmount.toString()),
          `dispute.refund.${dispute.id}`,
        );
      } else {
        await this.prisma.ad.update({
          where: { id: order.adId },
          data: {
            availableAmount: { increment: new Decimal(order.cryptoAmount.toString()).toFixed() as any },
          },
        });
      }
      await this.prisma.order.update({
        where: { id: order.id },
        data: { status: OrderStatus.CANCELLED, cancelledAt: new Date() },
      });
    }

    const updated = await this.prisma.dispute.update({
      where: { id: disputeId },
      data: {
        resolution: resolution as DisputeResolution,
        resolvedAt: new Date(),
        reason: notes ? `${dispute.reason ?? ''}\n[admin] ${notes}` : dispute.reason,
        assignedToId: dispute.assignedToId ?? adminId,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        actorId: adminId,
        action: 'dispute.resolve',
        target: dispute.id,
        payload: { resolution, notes } as Prisma.InputJsonValue,
      },
    });

    await this.notifyBoth(
      order,
      resolution === 'RELEASED_TO_BUYER' ? NotificationKind.ORDER_RELEASED : NotificationKind.ORDER_CANCELLED,
      { orderId: order.id, byAdmin: true, resolution },
    );
    return updated;
  }

  // ---------- Helpers ----------
  private async assertAdmin(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.role !== UserRole.ADMIN) {
      throw new ForbiddenException({ message: 'Admin required', reasonCode: 'NOT_ADMIN' });
    }
  }

  private async notifyBoth(
    order: { id: string; buyerId: string; sellerId: string },
    kind: NotificationKind,
    payload: any,
  ) {
    await this.prisma.notification.createMany({
      data: [
        { userId: order.buyerId, kind, payload: payload as Prisma.InputJsonValue },
        { userId: order.sellerId, kind, payload: payload as Prisma.InputJsonValue },
      ],
    });
    // Live push to anyone connected on the order's chat room.
    try {
      const room = await this.chat.ensureOrderRoom(order.id);
      this.gateway.emitToRoom(room.id, 'order:update', { orderId: order.id, kind, payload });
    } catch {
      // Non-fatal: chat is best-effort here.
    }
  }
}
