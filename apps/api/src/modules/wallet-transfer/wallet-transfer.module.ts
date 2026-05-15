import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { DepositsService } from './deposits.service';
import { WithdrawalsService } from './withdrawals.service';
import { WalletController } from './wallet.controller';
import { DepositsProcessor } from './deposits.processor';
import {
  WithdrawalBroadcastProcessor,
  WithdrawalConfirmProcessor,
} from './withdrawals.processor';
import {
  DEPOSIT_CONFIRM_QUEUE,
  WITHDRAWAL_BROADCAST_QUEUE,
  WITHDRAWAL_CONFIRM_QUEUE,
} from './wallet-transfer.queues';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    AuthModule,
    BullModule.registerQueue(
      { name: DEPOSIT_CONFIRM_QUEUE },
      { name: WITHDRAWAL_BROADCAST_QUEUE },
      { name: WITHDRAWAL_CONFIRM_QUEUE },
    ),
  ],
  controllers: [WalletController],
  providers: [
    DepositsService,
    WithdrawalsService,
    DepositsProcessor,
    WithdrawalBroadcastProcessor,
    WithdrawalConfirmProcessor,
  ],
  exports: [DepositsService, WithdrawalsService],
})
export class WalletTransferModule {}
