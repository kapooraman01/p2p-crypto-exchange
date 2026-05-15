import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { randomUUID } from 'crypto';
import { EnvService } from '../../common/config/env.service';
import { KYC_AUTO_APPROVE_QUEUE } from './kyc.queue';
import { KycProvider, StartKycInput } from './kyc.types';

@Injectable()
export class MockKycProvider implements KycProvider {
  private readonly logger = new Logger('KycProvider:Mock');

  constructor(
    private readonly env: EnvService,
    @InjectQueue(KYC_AUTO_APPROVE_QUEUE) private readonly queue: Queue,
  ) {}

  async start(input: StartKycInput): Promise<{ status: 'PENDING' | 'APPROVED'; externalRef: string }> {
    const externalRef = `mock-${randomUUID()}`;
    const mode = this.env.get('KYC_MOCK_MODE');
    if (mode === 'auto') {
      const delay = this.env.get('KYC_AUTO_APPROVE_DELAY_MS');
      await this.queue.add(
        'auto-approve',
        { userId: input.userId },
        { delay, removeOnComplete: true, removeOnFail: true },
      );
      this.logger.log(`Scheduled auto-approve for user=${input.userId} in ${delay}ms`);
    }
    // Even in auto mode we report PENDING; the worker flips it to APPROVED.
    return { status: 'PENDING', externalRef };
  }
}
