import { Decimal } from 'decimal.js';
import { FeeService } from './fee.service';

describe('FeeService', () => {
  const svc = new FeeService();

  it('returns 0 for the MVP default rate', () => {
    const fee = svc.computeOrderFee({ cryptoAmount: new Decimal('1.5'), buyerIsTaker: true });
    expect(fee.toFixed()).toBe('0');
  });

  it('scales linearly with the order size', () => {
    // Force the internal taker rate via a subclass to prove the math.
    class FivePctTaker extends FeeService {
      // @ts-expect-error - bend access for the test
      readonly takerRate = new Decimal('0.05');
    }
    const f = new FivePctTaker();
    expect(f.computeOrderFee({ cryptoAmount: new Decimal('10'), buyerIsTaker: true }).toFixed())
      .toBe('0.5');
  });
});
