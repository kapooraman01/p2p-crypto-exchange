import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { DepositsService } from './deposits.service';
import { DEPOSIT_CONFIRM_QUEUE } from './wallet-transfer.queues';

@Processor(DEPOSIT_CONFIRM_QUEUE)
export class DepositsProcessor extends WorkerHost {
  private readonly logger = new Logger('DepositsProcessor');

  constructor(private readonly deposits: DepositsService) {
    super();
  }

  async process(job: Job<{ depositId: string }>): Promise<void> {
    const result = await this.deposits.processPendingConfirmation(job.data.depositId);
    if (!result.done) {
      // Throw to use bullmq's retry/backoff machinery
      throw new Error('Deposit not yet confirmed; will retry');
    }
  }
}
