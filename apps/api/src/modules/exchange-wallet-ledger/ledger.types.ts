import { LedgerTransactionKind, WalletActivityDirection, WalletActivityKind, WalletActivityStatus } from '@prisma/client';
import { Decimal } from 'decimal.js';

export interface LedgerEntryInput {
  accountId: string;
  amount: Decimal;
}

export interface PostLedgerInput {
  kind: LedgerTransactionKind;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
  entries: LedgerEntryInput[];
}

export interface RecordActivityInput {
  userId: string | null;
  assetId: string;
  kind: WalletActivityKind;
  status: WalletActivityStatus;
  direction: WalletActivityDirection;
  amount: Decimal;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  ledgerTransactionId?: string | null;
  rejectionReason?: string | null;
  metadata?: Record<string, unknown> | null;
}
