import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ReconciliationService, RECONCILE_QUEUE } from './reconciliation.service';

@Processor(RECONCILE_QUEUE)
export class ReconciliationProcessor extends WorkerHost {
  private readonly logger = new Logger('ReconciliationProcessor');

  constructor(
    private readonly prisma: PrismaService,
    private readonly reconciliation: ReconciliationService,
  ) {
    super();
  }

  async process(_job: Job): Promise<void> {
    const assets = await this.prisma.asset.findMany({ where: { isActive: true } });
    for (const a of assets) {
      try {
        await this.reconciliation.runForAsset(a.id);
      } catch (err) {
        this.logger.error(`Reconcile failed for ${a.symbol}: ${(err as Error).message}`);
      }
    }
  }
}
