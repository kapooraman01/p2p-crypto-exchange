import { BadRequestException, Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { Prisma, LedgerTransaction, AccountKind, AccountOwnerKind } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { LedgerEntryInput, PostLedgerInput, RecordActivityInput } from './ledger.types';

/**
 * LedgerService is the only writer for `LedgerTransaction`+`LedgerEntry` and
 * `WalletActivity`. The DB-level deferred constraint trigger guarantees that no
 * transaction can be committed unless the entries sum to zero per asset.
 *
 * All callers must pass an `idempotencyKey` derived from the originating event
 * (e.g. `deposit.confirmed.<depositId>`); replays will be coalesced.
 */
@Injectable()
export class LedgerService {
  constructor(private readonly prisma: PrismaService) {}

  // ============================================================
  // Posting
  // ============================================================

  async post(input: PostLedgerInput): Promise<LedgerTransaction> {
    this.validateZeroSum(input.entries);

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.ledgerTransaction.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: { entries: true },
      });
      if (existing) {
        return existing;
      }

      const created = await tx.ledgerTransaction.create({
        data: {
          kind: input.kind,
          idempotencyKey: input.idempotencyKey,
          metadata: (input.metadata as Prisma.InputJsonValue) ?? undefined,
        },
      });

      // We need to know each entry's assetId to write LedgerEntry rows.
      const accountIds = input.entries.map((e) => e.accountId);
      const accounts = await tx.account.findMany({ where: { id: { in: accountIds } } });
      const byId = new Map(accounts.map((a) => [a.id, a]));
      const dataRows = input.entries.map((e) => {
        const account = byId.get(e.accountId);
        if (!account) {
          throw new BadRequestException(`Unknown account: ${e.accountId}`);
        }
        return {
          transactionId: created.id,
          accountId: e.accountId,
          assetId: account.assetId,
          amount: e.amount.toFixed(),
        };
      });
      await tx.ledgerEntry.createMany({ data: dataRows });
      return created;
    });
  }

  async recordActivity(input: RecordActivityInput): Promise<void> {
    await this.prisma.walletActivity.create({
      data: {
        userId: input.userId,
        assetId: input.assetId,
        kind: input.kind,
        status: input.status,
        direction: input.direction,
        amount: input.amount.toFixed(),
        relatedEntityType: input.relatedEntityType ?? undefined,
        relatedEntityId: input.relatedEntityId ?? undefined,
        ledgerTransactionId: input.ledgerTransactionId ?? undefined,
        rejectionReason: input.rejectionReason ?? undefined,
        metadata: (input.metadata as Prisma.InputJsonValue) ?? undefined,
      },
    });
  }

  private validateZeroSum(entries: LedgerEntryInput[]): void {
    if (entries.length === 0) {
      throw new BadRequestException('Ledger transaction must contain entries');
    }
    const total = entries.reduce((acc, e) => acc.plus(e.amount), new Decimal(0));
    if (!total.isZero()) {
      throw new BadRequestException(`Entries do not sum to zero (sum=${total.toFixed()})`);
    }
  }

  // ============================================================
  // Read helpers
  // ============================================================

  async balanceFor(accountId: string): Promise<Decimal> {
    const agg = await this.prisma.ledgerEntry.aggregate({
      where: { accountId },
      _sum: { amount: true },
    });
    return new Decimal(agg._sum.amount?.toString() ?? '0');
  }

  /**
   * User-facing balances. The double-entry convention used in this codebase:
   *   - Asset accounts (HOT_WALLET) grow with positive entry amounts (debit).
   *   - Liability accounts (USER.AVAILABLE, USER.ESCROW) grow with negative
   *     entry amounts (credit).
   * So a user's displayed balance is the *negation* of the signed entry sum
   * for their account.
   */
  async userBalances(userId: string) {
    const accounts = await this.prisma.account.findMany({
      where: { ownerKind: AccountOwnerKind.USER, ownerUserId: userId },
      include: { asset: true },
    });
    const ids = accounts.map((a) => a.id);
    const sums = ids.length
      ? await this.prisma.$queryRaw<{ accountId: string; total: string }[]>(
          Prisma.sql`
            SELECT "accountId", COALESCE(SUM(amount), 0)::text as total
            FROM "LedgerEntry"
            WHERE "accountId" IN (${Prisma.join(ids)})
            GROUP BY "accountId"
          `,
        )
      : [];
    const totals = new Map(sums.map((s) => [s.accountId, new Decimal(s.total)]));
    return accounts.map((a) => {
      const raw = totals.get(a.id) ?? new Decimal(0);
      // User accounts are liabilities → display = -signedBalance.
      const display = raw.negated();
      return {
        accountId: a.id,
        asset: a.asset.symbol,
        kind: a.accountKind as AccountKind,
        balance: display.toFixed(),
      };
    });
  }

  async userAvailableBalance(userId: string, assetId: string): Promise<Decimal> {
    const acct = await this.prisma.account.findFirst({
      where: {
        ownerKind: AccountOwnerKind.USER,
        ownerUserId: userId,
        assetId,
        accountKind: AccountKind.AVAILABLE,
      },
    });
    if (!acct) return new Decimal(0);
    return (await this.balanceFor(acct.id)).negated();
  }

  async userEscrowBalance(userId: string, assetId: string): Promise<Decimal> {
    const acct = await this.prisma.account.findFirst({
      where: {
        ownerKind: AccountOwnerKind.USER,
        ownerUserId: userId,
        assetId,
        accountKind: AccountKind.ESCROW,
      },
    });
    if (!acct) return new Decimal(0);
    return (await this.balanceFor(acct.id)).negated();
  }

  async hotWalletLedgerBalance(assetId: string): Promise<Decimal> {
    const acct = await this.prisma.account.findFirst({
      where: {
        ownerKind: AccountOwnerKind.HOT_WALLET,
        assetId,
        accountKind: AccountKind.BALANCE,
      },
    });
    if (!acct) return new Decimal(0);
    return this.balanceFor(acct.id);
  }
}
