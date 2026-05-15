import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { OrderStatus } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { ProofUploadDto } from './orders.dto';

@Injectable()
export class ProofService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async createUploadUrl(orderId: string, userId: string, dto: ProofUploadDto) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');
    if (order.buyerId !== userId) {
      throw new ForbiddenException({
        message: 'Only the buyer can upload payment proof',
        reasonCode: 'NOT_BUYER',
      });
    }
    const allowed: OrderStatus[] = [OrderStatus.ACCEPTED, OrderStatus.PAID, OrderStatus.DISPUTED];
    if (!allowed.includes(order.status)) {
      throw new BadRequestException({
        message: 'Proof can only be uploaded after the order is accepted',
        reasonCode: 'INVALID_ORDER_STATE',
      });
    }
    const ext = guessExt(dto.contentType);
    const key = `proofs/${orderId}/${randomUUID()}${ext}`;
    return this.storage.createPresignedUploadUrl({ key, contentType: dto.contentType });
  }

  async createDownloadUrl(orderId: string, userId: string, role: 'USER' | 'ADMIN') {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');
    if (role !== 'ADMIN' && order.sellerId !== userId && order.buyerId !== userId) {
      throw new ForbiddenException({ message: 'Not allowed', reasonCode: 'NOT_PARTY' });
    }
    if (!order.proofKey) {
      throw new NotFoundException({ message: 'No proof uploaded yet', reasonCode: 'NO_PROOF' });
    }
    const url = await this.storage.createPresignedDownloadUrl(order.proofKey);
    return { url };
  }
}

function guessExt(contentType: string): string {
  const ct = contentType.toLowerCase();
  if (ct.startsWith('image/png')) return '.png';
  if (ct.startsWith('image/jpeg') || ct.startsWith('image/jpg')) return '.jpg';
  if (ct.startsWith('image/webp')) return '.webp';
  if (ct.startsWith('application/pdf')) return '.pdf';
  return '';
}
