import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { OrdersTimerProcessor } from './orders.processor';
import { ProofService } from './proof.service';
import { ORDER_TIMER_QUEUE } from './orders.queues';
import { AdsModule } from '../ads/ads.module';

@Module({
  imports: [
    BullModule.registerQueue({ name: ORDER_TIMER_QUEUE }),
    AdsModule,
  ],
  controllers: [OrdersController],
  providers: [OrdersService, OrdersTimerProcessor, ProofService],
  exports: [OrdersService],
})
export class OrdersModule {}
