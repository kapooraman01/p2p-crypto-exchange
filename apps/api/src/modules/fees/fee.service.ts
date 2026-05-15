import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';

/**
 * FeeService computes maker/taker fees. MVP defaults to 0% which keeps the
 * ledger paths fully exercised (entries are skipped only when fee == 0).
 *
 * Production can flip this on by changing the static rates or by reading them
 * from config without changing call sites.
 */
@Injectable()
export class FeeService {
  // Configurable per-order fee. MVP keeps this at 0%.
  private readonly takerRate = new Decimal('0');
  private readonly makerRate = new Decimal('0');

  computeOrderFee(input: {
    cryptoAmount: Decimal;
    /** Whether the BUYER initiated the order against an existing ad (taker). */
    buyerIsTaker: boolean;
  }): Decimal {
    const rate = input.buyerIsTaker ? this.takerRate : this.makerRate;
    return input.cryptoAmount.mul(rate);
  }
}
