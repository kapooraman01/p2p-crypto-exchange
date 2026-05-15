import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { KycController } from './kyc.controller';
import { KycService } from './kyc.service';
import { MockKycProvider } from './mock-kyc.provider';
import { KycAutoApproveProcessor } from './kyc.processor';
import { KYC_PROVIDER } from './kyc.types';
import { KYC_AUTO_APPROVE_QUEUE } from './kyc.queue';

@Module({
  imports: [BullModule.registerQueue({ name: KYC_AUTO_APPROVE_QUEUE })],
  controllers: [KycController],
  providers: [
    KycService,
    MockKycProvider,
    KycAutoApproveProcessor,
    { provide: KYC_PROVIDER, useExisting: MockKycProvider },
  ],
  exports: [KycService],
})
export class KycModule {}
