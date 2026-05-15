import { Global, Module, OnModuleInit } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { LedgerService } from './ledger.service';
import { AccountService } from './account.service';
import { ReconciliationService, RECONCILE_QUEUE } from './reconciliation.service';
import { ReconciliationProcessor } from './reconciliation.processor';
import { BlockchainModule } from '../blockchain/blockchain.module';

@Global()
@Module({
  imports: [
    BlockchainModule,
    BullModule.registerQueue({ name: RECONCILE_QUEUE }),
  ],
  providers: [LedgerService, AccountService, ReconciliationService, ReconciliationProcessor],
  exports: [LedgerService, AccountService, ReconciliationService],
})
export class ExchangeWalletLedgerModule implements OnModuleInit {
  constructor(private readonly reconciliation: ReconciliationService) {}

  async onModuleInit(): Promise<void> {
    await this.reconciliation.scheduleRecurring();
  }
}
