import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { KycStatus } from '@prisma/client';
import type { KycRecordResponse, StartKycDto } from '@exchange/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import { KYC_PROVIDER, KycProvider } from './kyc.types';

@Injectable()
export class KycService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(KYC_PROVIDER) private readonly provider: KycProvider,
  ) {}

  async start(userId: string, dto: StartKycDto): Promise<KycRecordResponse> {
    const kyc = await this.prisma.kycRecord.findUnique({ where: { userId } });
    if (kyc && (kyc.status === KycStatus.APPROVED || kyc.status === KycStatus.PENDING)) {
      return this.toResponse(kyc.status, kyc.provider, kyc.updatedAt, kyc.rejectionReason);
    }
    const { status, externalRef } = await this.provider.start({
      userId,
      fullName: dto.fullName,
      country: dto.country,
      documentRef: dto.documentRef,
    });
    const updated = await this.prisma.kycRecord.upsert({
      where: { userId },
      create: {
        userId,
        status: status === 'APPROVED' ? KycStatus.APPROVED : KycStatus.PENDING,
        provider: 'mock',
        externalRef,
        fullName: dto.fullName,
        country: dto.country,
        documentRef: dto.documentRef,
        submittedAt: new Date(),
      },
      update: {
        status: status === 'APPROVED' ? KycStatus.APPROVED : KycStatus.PENDING,
        provider: 'mock',
        externalRef,
        fullName: dto.fullName,
        country: dto.country,
        documentRef: dto.documentRef,
        submittedAt: new Date(),
        rejectionReason: null,
      },
    });
    return this.toResponse(updated.status, updated.provider, updated.updatedAt, updated.rejectionReason);
  }

  async getStatusForUser(userId: string): Promise<KycRecordResponse> {
    const kyc = await this.prisma.kycRecord.findUnique({ where: { userId } });
    return this.toResponse(
      kyc?.status ?? KycStatus.NONE,
      kyc?.provider ?? 'mock',
      kyc?.updatedAt ?? new Date(),
      kyc?.rejectionReason ?? null,
    );
  }

  async adminListPending() {
    return this.prisma.kycRecord.findMany({
      where: { status: KycStatus.PENDING },
      include: {
        user: {
          select: { id: true, username: true, email: true, displayName: true },
        },
      },
      orderBy: { submittedAt: 'asc' },
    });
  }

  async adminReview(
    kycId: string,
    decision: 'APPROVE' | 'REJECT',
    reason: string | undefined,
    adminId: string,
  ): Promise<void> {
    const kyc = await this.prisma.kycRecord.findUnique({ where: { id: kycId } });
    if (!kyc) throw new BadRequestException('KYC record not found');
    const next = decision === 'APPROVE' ? KycStatus.APPROVED : KycStatus.REJECTED;
    await this.prisma.kycRecord.update({
      where: { id: kycId },
      data: {
        status: next,
        rejectionReason: decision === 'REJECT' ? (reason || 'Rejected by admin') : null,
        decidedAt: new Date(),
        decidedById: adminId,
      },
    });
    await this.prisma.notification.create({
      data: {
        userId: kyc.userId,
        kind: decision === 'APPROVE' ? 'KYC_APPROVED' : 'KYC_REJECTED',
        payload: { reason: reason ?? null, adminId },
      },
    });
  }

  private toResponse(
    status: KycStatus,
    provider: string,
    updatedAt: Date,
    rejectionReason: string | null,
  ): KycRecordResponse {
    return {
      status: status as KycRecordResponse['status'],
      provider,
      updatedAt: updatedAt.toISOString(),
      rejectionReason,
    };
  }
}
