import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AccountKind, AdKind, AdStatus, LedgerTransactionKind, Prisma } from '@prisma/client';
import { Decimal } from 'decimal.js';
import { PrismaService } from '../../common/prisma/prisma.service';
import { EncryptionService } from '../../common/crypto/encryption.service';
import { PaymentMethodsService } from '../payment-methods/payment-methods.service';
import { TransactionValidationService } from '../transaction-validation/transaction-validation.service';
import { LedgerService } from '../exchange-wallet-ledger/ledger.service';
import { AccountService } from '../exchange-wallet-ledger/account.service';
import { CreateAdDto, ListAdsQuery, UpdateAdDto } from './ads.dto';

@Injectable()
export class AdsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: EncryptionService,
    private readonly paymentMethods: PaymentMethodsService,
    private readonly validation: TransactionValidationService,
    private readonly ledger: LedgerService,
    private readonly accounts: AccountService,
  ) {}

  async create(userId: string, dto: CreateAdDto) {
    await this.validation.assertUserCanTrade(userId);
    const asset = await this.validation.assertAssetActive(dto.assetSymbol);

    const fiat = await this.prisma.fiatCurrency.findUnique({ where: { code: dto.fiatCurrency.toUpperCase() } });
    if (!fiat || !fiat.isActive) {
      throw new BadRequestException({ message: 'Unknown fiat currency', reasonCode: 'FIAT_INVALID' });
    }

    const price = new Decimal(dto.pricePerUnit);
    const total = new Decimal(dto.totalAmount);
    const minF = new Decimal(dto.minOrderFiat);
    const maxF = new Decimal(dto.maxOrderFiat);
    if (price.lte(0) || total.lte(0) || minF.lte(0) || maxF.lt(minF)) {
      throw new BadRequestException({ message: 'Invalid numeric fields', reasonCode: 'AD_INVALID_NUMERICS' });
    }
    if (maxF.gt(total.mul(price))) {
      throw new BadRequestException({
        message: 'maxOrderFiat exceeds totalAmount * pricePerUnit',
        reasonCode: 'AD_MAX_EXCEEDS_TOTAL',
      });
    }

    // Verify payment methods + encrypt fields
    const adPaymentInserts: { paymentMethodId: string; fieldsEncrypted: Buffer }[] = [];
    for (const pm of dto.paymentMethods) {
      const method = await this.paymentMethods.getOrThrow(pm.paymentMethodId);
      this.paymentMethods.validateFields(method.fieldSchema as any, pm.fields as any);
      adPaymentInserts.push({
        paymentMethodId: method.id,
        fieldsEncrypted: this.encryption.encryptJson(pm.fields),
      });
    }

    // Pre-create the user's AVAILABLE/ESCROW accounts BEFORE opening a tx so
    // that the LedgerService (which opens its own tx) can see them.
    if (dto.kind === 'SELL') {
      const available = await this.validation.getAvailableBalance(userId, asset.id);
      if (available.lt(total)) {
        throw new BadRequestException({
          message: `Insufficient balance (have ${available.toFixed()})`,
          reasonCode: 'INSUFFICIENT_BALANCE',
        });
      }
      await this.accounts.getOrCreate({ kind: 'USER', userId }, asset.id, AccountKind.AVAILABLE);
      await this.accounts.getOrCreate({ kind: 'USER', userId }, asset.id, AccountKind.ESCROW);
    }

    const ad = await this.prisma.ad.create({
      data: {
        kind: dto.kind as AdKind,
        userId,
        assetId: asset.id,
        fiatCurrency: fiat.code,
        pricePerUnit: price.toFixed(),
        totalAmount: total.toFixed(),
        availableAmount: total.toFixed(),
        minOrderFiat: minF.toFixed(),
        maxOrderFiat: maxF.toFixed(),
        terms: dto.terms,
        status: AdStatus.ACTIVE,
        paymentMethods: { create: adPaymentInserts },
      },
      include: { paymentMethods: { include: { paymentMethod: true } } },
    });

    if (dto.kind === 'SELL') {
      const userAvailable = await this.accounts.getOrCreate(
        { kind: 'USER', userId },
        asset.id,
        AccountKind.AVAILABLE,
      );
      const userEscrow = await this.accounts.getOrCreate(
        { kind: 'USER', userId },
        asset.id,
        AccountKind.ESCROW,
      );
      await this.ledger.post({
        kind: LedgerTransactionKind.ESCROW_LOCK,
        idempotencyKey: `ad.escrow_lock.${ad.id}`,
        metadata: { adId: ad.id, reason: 'SELL_AD_TOTAL_LOCK' },
        entries: [
          // Debit AVAILABLE (liability down), credit ESCROW (liability up)
          { accountId: userAvailable.id, amount: total },
          { accountId: userEscrow.id, amount: total.negated() },
        ],
      });
    }
    return ad;
  }

  async listMine(userId: string) {
    return this.prisma.ad.findMany({
      where: { userId, status: { in: [AdStatus.ACTIVE, AdStatus.PAUSED] } },
      include: { asset: true, paymentMethods: { include: { paymentMethod: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async listMarketplace(query: ListAdsQuery) {
    const where: Prisma.AdWhereInput = {
      status: AdStatus.ACTIVE,
      availableAmount: { gt: 0 },
    };
    if (query.kind) where.kind = query.kind as AdKind;
    if (query.assetSymbol) where.asset = { symbol: query.assetSymbol };
    if (query.fiatCurrency) where.fiatCurrency = query.fiatCurrency.toUpperCase();
    if (query.paymentMethodId) {
      where.paymentMethods = { some: { paymentMethodId: query.paymentMethodId } };
    }
    return this.prisma.ad.findMany({
      where,
      take: query.limit,
      skip: query.offset,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: {
        asset: true,
        user: { select: { id: true, username: true, displayName: true } },
        paymentMethods: { include: { paymentMethod: { select: { id: true, code: true, displayName: true } } } },
      },
    });
  }

  async get(id: string) {
    const ad = await this.prisma.ad.findUnique({
      where: { id },
      include: {
        asset: true,
        user: { select: { id: true, username: true, displayName: true } },
        paymentMethods: { include: { paymentMethod: true } },
      },
    });
    if (!ad) throw new NotFoundException('Ad not found');
    return ad;
  }

  async update(userId: string, adId: string, dto: UpdateAdDto) {
    const ad = await this.prisma.ad.findUnique({ where: { id: adId } });
    if (!ad) throw new NotFoundException('Ad not found');
    if (ad.userId !== userId) {
      throw new ForbiddenException({ message: 'You do not own this ad', reasonCode: 'NOT_AD_OWNER' });
    }
    const data: Prisma.AdUpdateInput = {};
    if (dto.pricePerUnit) data.pricePerUnit = dto.pricePerUnit;
    if (dto.minOrderFiat) data.minOrderFiat = dto.minOrderFiat;
    if (dto.maxOrderFiat) data.maxOrderFiat = dto.maxOrderFiat;
    if (dto.terms !== undefined) data.terms = dto.terms;
    if (dto.status) data.status = dto.status as AdStatus;
    // We intentionally don't allow editing totalAmount here (would require
    // adjusting escrow). Users can close the ad and create a new one.
    return this.prisma.ad.update({ where: { id: adId }, data });
  }

  async closeAndRefund(userId: string, adId: string) {
    const ad = await this.prisma.ad.findUnique({ where: { id: adId } });
    if (!ad) throw new NotFoundException('Ad not found');
    if (ad.userId !== userId) {
      throw new ForbiddenException({ message: 'You do not own this ad', reasonCode: 'NOT_AD_OWNER' });
    }
    if (ad.status === AdStatus.CLOSED) {
      return { ok: true };
    }
    const updated = await this.prisma.ad.update({
      where: { id: adId },
      data: { status: AdStatus.CLOSED },
    });
    if (ad.kind === AdKind.SELL) {
      const refund = new Decimal(ad.availableAmount.toString());
      if (refund.gt(0)) {
        const available = await this.accounts.getOrCreate(
          { kind: 'USER', userId },
          ad.assetId,
          AccountKind.AVAILABLE,
        );
        const escrow = await this.accounts.getOrCreate(
          { kind: 'USER', userId },
          ad.assetId,
          AccountKind.ESCROW,
        );
        await this.ledger.post({
          kind: LedgerTransactionKind.ESCROW_REFUND,
          idempotencyKey: `ad.escrow_refund.${ad.id}`,
          metadata: { adId: ad.id, reason: 'AD_CLOSED' },
          entries: [
            { accountId: escrow.id, amount: refund },
            { accountId: available.id, amount: refund.negated() },
          ],
        });
      }
    }
    return updated;
  }

  async assertOrderAmountAllowed(adId: string, fiatAmount: Decimal): Promise<void> {
    const ad = await this.prisma.ad.findUnique({ where: { id: adId } });
    if (!ad) throw new NotFoundException('Ad not found');
    if (ad.status !== AdStatus.ACTIVE) {
      throw new BadRequestException({ message: 'Ad is not active', reasonCode: 'AD_NOT_ACTIVE' });
    }
    const min = new Decimal(ad.minOrderFiat.toString());
    const max = new Decimal(ad.maxOrderFiat.toString());
    if (fiatAmount.lt(min) || fiatAmount.gt(max)) {
      throw new BadRequestException({
        message: `Fiat amount out of bounds (${min.toFixed()} - ${max.toFixed()})`,
        reasonCode: 'AD_AMOUNT_BOUNDS',
      });
    }
  }
}
