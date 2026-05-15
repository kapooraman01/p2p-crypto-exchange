import { Module } from '@nestjs/common';
import { AdsService } from './ads.service';
import { AdsController } from './ads.controller';
import { PaymentMethodsModule } from '../payment-methods/payment-methods.module';

@Module({
  imports: [PaymentMethodsModule],
  controllers: [AdsController],
  providers: [AdsService],
  exports: [AdsService],
})
export class AdsModule {}
