import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, forwardRef, Inject } from '@nestjs/common';
import { Job } from 'bullmq';
import { ORDER_TIMER_QUEUE, OrderTimerKind } from './orders.queues';
import { OrdersService } from './orders.service';

@Processor(ORDER_TIMER_QUEUE)
export class OrdersTimerProcessor extends WorkerHost {
  private readonly logger = new Logger(OrdersTimerProcessor.name);

  constructor(
    @Inject(forwardRef(() => OrdersService))
    private readonly orders: OrdersService,
  ) {
    super();
  }

  async process(job: Job<{ orderId: string; kind: OrderTimerKind }>): Promise<void> {
    this.logger.log(`Timer fired: ${job.data.kind} for order ${job.data.orderId}`);
    try {
      await this.orders.onTimerFired(job.data.orderId, job.data.kind);
    } catch (err) {
      this.logger.error(
        `Timer ${job.data.kind} failed for ${job.data.orderId}: ${(err as Error).message}`,
      );
      throw err;
    }
  }
}
