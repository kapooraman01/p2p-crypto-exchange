import { BadRequestException } from '@nestjs/common';
import { OrderStatus } from '@prisma/client';
import { TransactionValidationService } from './transaction-validation.service';

describe('TransactionValidationService.assertOrderTransition', () => {
  const svc = new TransactionValidationService({} as any, {} as any);

  it('permits the happy path', () => {
    expect(() => svc.assertOrderTransition(OrderStatus.CREATED, OrderStatus.ACCEPTED)).not.toThrow();
    expect(() => svc.assertOrderTransition(OrderStatus.ACCEPTED, OrderStatus.PAID)).not.toThrow();
    expect(() => svc.assertOrderTransition(OrderStatus.PAID, OrderStatus.COMPLETED)).not.toThrow();
  });

  it('permits dispute branches', () => {
    expect(() => svc.assertOrderTransition(OrderStatus.ACCEPTED, OrderStatus.DISPUTED)).not.toThrow();
    expect(() => svc.assertOrderTransition(OrderStatus.PAID, OrderStatus.DISPUTED)).not.toThrow();
    expect(() => svc.assertOrderTransition(OrderStatus.DISPUTED, OrderStatus.COMPLETED)).not.toThrow();
    expect(() => svc.assertOrderTransition(OrderStatus.DISPUTED, OrderStatus.CANCELLED)).not.toThrow();
  });

  it('rejects impossible jumps', () => {
    expect(() => svc.assertOrderTransition(OrderStatus.CREATED, OrderStatus.COMPLETED))
      .toThrow(BadRequestException);
    expect(() => svc.assertOrderTransition(OrderStatus.COMPLETED, OrderStatus.CREATED))
      .toThrow(BadRequestException);
    expect(() => svc.assertOrderTransition(OrderStatus.CANCELLED, OrderStatus.COMPLETED))
      .toThrow(BadRequestException);
  });
});
