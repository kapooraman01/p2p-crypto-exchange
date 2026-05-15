import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { KycStatus } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { KYC_AUTO_APPROVE_QUEUE } from './kyc.queue';

@Processor(KYC_AUTO_APPROVE_QUEUE)
export class KycAutoApproveProcessor extends WorkerHost {
  private readonly logger = new Logger('KycAutoApproveProcessor');

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async process(job: Job<{ userId: string }>): Promise<void> {
    const { userId } = job.data;
    const kyc = await this.prisma.kycRecord.findUnique({ where: { userId } });
    if (!kyc) {
      this.logger.warn(`No KYC record for user=${userId}`);
      return;
    }
    if (kyc.status !== KycStatus.PENDING) {
      this.logger.log(`Skipping auto-approve for user=${userId}, status=${kyc.status}`);
      return;
    }
    await this.prisma.kycRecord.update({
      where: { userId },
      data: { status: KycStatus.APPROVED, decidedAt: new Date() },
    });
    await this.prisma.notification.create({
      data: { userId, kind: 'KYC_APPROVED', payload: { source: 'mock-auto' } },
    });
    this.logger.log(`Auto-approved KYC for user=${userId}`);
  }
}
