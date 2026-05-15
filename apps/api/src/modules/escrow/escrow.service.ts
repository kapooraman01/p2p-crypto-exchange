import { Injectable } from '@nestjs/common';
import { AccountKind, LedgerTransactionKind } from '@prisma/client';
import { Decimal } from 'decimal.js';
import { LedgerService } from '../exchange-wallet-ledger/ledger.service';
import { AccountService } from '../exchange-wallet-ledger/account.service';

/**
 * EscrowService is a thin facade that funnels all escrow operations through
 * the ledger with deterministic idempotency keys. It never writes the ledger
 * directly; it only composes LedgerService.post calls.
 *
 * Convention: liabilities (USER.* accounts) increase via NEGATIVE entries and
 * decrease via POSITIVE entries.
 */
@Injectable()
export class EscrowService {
  constructor(
    private readonly ledger: LedgerService,
    private readonly accounts: AccountService,
  ) {}

  /** Lock `amount` from a user's AVAILABLE into their ESCROW. */
  async lock(sellerId: string, assetId: string, amount: Decimal, idempotencyKey: string) {
    const available = await this.accounts.getOrCreate(
      { kind: 'USER', userId: sellerId },
      assetId,
      AccountKind.AVAILABLE,
    );
    const escrow = await this.accounts.getOrCreate(
      { kind: 'USER', userId: sellerId },
      assetId,
      AccountKind.ESCROW,
    );
    return this.ledger.post({
      kind: LedgerTransactionKind.ESCROW_LOCK,
      idempotencyKey,
      metadata: { sellerId, amount: amount.toFixed() },
      entries: [
        { accountId: available.id, amount: amount },        // debit available (liability down)
        { accountId: escrow.id, amount: amount.negated() }, // credit escrow (liability up)
      ],
    });
  }

  /** Release `amount` from seller ESCROW to buyer AVAILABLE. Optional fee splits. */
  async releaseToBuyer(args: {
    sellerId: string;
    buyerId: string;
    assetId: string;
    amount: Decimal;
    feeAmount: Decimal;
    idempotencyKey: string;
  }) {
    const sellerEscrow = await this.accounts.getOrCreate(
      { kind: 'USER', userId: args.sellerId },
      args.assetId,
      AccountKind.ESCROW,
    );
    const buyerAvailable = await this.accounts.getOrCreate(
      { kind: 'USER', userId: args.buyerId },
      args.assetId,
      AccountKind.AVAILABLE,
    );
    const entries = [
      { accountId: sellerEscrow.id, amount: args.amount },   // debit seller's escrow
      { accountId: buyerAvailable.id, amount: args.amount.negated() }, // credit buyer's available
    ];
    if (args.feeAmount.gt(0)) {
      // Take the fee out of the buyer (or seller, depending on policy). For
      // MVP we charge the buyer: buyer.available receives (amount - fee), and
      // fee goes to SYSTEM.FEE.
      const systemFee = await this.accounts.getOrCreate(
        { kind: 'SYSTEM' },
        args.assetId,
        AccountKind.FEE,
      );
      // Adjust buyer credit: we already credited the buyer with the full amount.
      // Now charge them the fee (debit liability = +fee on buyer.available), and
      // park it on SYSTEM.FEE (a system asset-like account, +fee on its balance).
      entries.push({ accountId: buyerAvailable.id, amount: args.feeAmount });
      entries.push({ accountId: systemFee.id, amount: args.feeAmount.negated() });
    }
    return this.ledger.post({
      kind: LedgerTransactionKind.ESCROW_RELEASE,
      idempotencyKey: args.idempotencyKey,
      metadata: {
        sellerId: args.sellerId,
        buyerId: args.buyerId,
        amount: args.amount.toFixed(),
        feeAmount: args.feeAmount.toFixed(),
      },
      entries,
    });
  }

  /** Refund seller's ESCROW back to their AVAILABLE. */
  async refundToSeller(sellerId: string, assetId: string, amount: Decimal, idempotencyKey: string) {
    const available = await this.accounts.getOrCreate(
      { kind: 'USER', userId: sellerId },
      assetId,
      AccountKind.AVAILABLE,
    );
    const escrow = await this.accounts.getOrCreate(
      { kind: 'USER', userId: sellerId },
      assetId,
      AccountKind.ESCROW,
    );
    return this.ledger.post({
      kind: LedgerTransactionKind.ESCROW_REFUND,
      idempotencyKey,
      metadata: { sellerId, amount: amount.toFixed() },
      entries: [
        { accountId: escrow.id, amount: amount },           // debit escrow (liability down)
        { accountId: available.id, amount: amount.negated() }, // credit available (liability up)
      ],
    });
  }
}
