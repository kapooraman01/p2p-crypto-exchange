import { Global, Module } from '@nestjs/common';
import { TransactionValidationService } from './transaction-validation.service';

@Global()
@Module({
  providers: [TransactionValidationService],
  exports: [TransactionValidationService],
})
export class TransactionValidationModule {}
