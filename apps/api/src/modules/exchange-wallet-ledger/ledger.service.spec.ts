import { BadRequestException } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { LedgerService } from './ledger.service';

describe('LedgerService.validateZeroSum', () => {
  const svc = new LedgerService({} as any);

  it('throws when entries do not sum to zero', () => {
    expect(() =>
      (svc as any).validateZeroSum([
        { accountId: 'a', amount: new Decimal(10) },
        { accountId: 'b', amount: new Decimal(-5) },
      ]),
    ).toThrow(BadRequestException);
  });

  it('passes when entries sum to zero', () => {
    expect(() =>
      (svc as any).validateZeroSum([
        { accountId: 'a', amount: new Decimal(10) },
        { accountId: 'b', amount: new Decimal(-10) },
      ]),
    ).not.toThrow();
  });

  it('throws on empty entries', () => {
    expect(() => (svc as any).validateZeroSum([])).toThrow(BadRequestException);
  });
});
