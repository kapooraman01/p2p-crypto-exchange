import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { WithdrawalsService } from './withdrawals.service';
import { WITHDRAWAL_BROADCAST_QUEUE, WITHDRAWAL_CONFIRM_QUEUE } from './wallet-transfer.queues';

@Processor(WITHDRAWAL_BROADCAST_QUEUE)
export class WithdrawalBroadcastProcessor extends WorkerHost {
  constructor(private readonly w: WithdrawalsService) {
    super();
  }
  async process(job: Job<{ withdrawalId: string }>): Promise<void> {
    await this.w.processBroadcast(job.data.withdrawalId);
  }
}

@Processor(WITHDRAWAL_CONFIRM_QUEUE)
export class WithdrawalConfirmProcessor extends WorkerHost {
  constructor(private readonly w: WithdrawalsService) {
    super();
  }
  async process(job: Job<{ withdrawalId: string }>): Promise<void> {
    const result = await this.w.processConfirm(job.data.withdrawalId);
    if (!result.done) {
      throw new Error('Withdrawal not yet confirmed; will retry');
    }
  }
}
