import { Decimal } from 'decimal.js';

export const BLOCKCHAIN_SERVICE = Symbol('BLOCKCHAIN_SERVICE');

export interface OnChainTransfer {
  txHash: string;
  fromAddress: string;
  toAddress: string;
  amount: Decimal;
  blockNumber: number | null;
  confirmations: number;
}

export interface BroadcastResult {
  txHash: string;
}

export interface BlockchainService {
  getHotWalletAddress(assetSymbol: string): Promise<string>;
  getTransaction(assetSymbol: string, txHash: string): Promise<OnChainTransfer | null>;
  getConfirmations(assetSymbol: string, txHash: string): Promise<number>;
  getHotWalletBalance(assetSymbol: string): Promise<Decimal>;
  /**
   * Simulate the broadcast of a hot-wallet -> external transfer.
   * For mock it credits a ChainTx OUTBOUND and decrements the hot-wallet balance.
   */
  broadcastWithdrawal(input: {
    assetSymbol: string;
    toAddress: string;
    amount: Decimal;
  }): Promise<BroadcastResult>;
  /**
   * List inbound chain transfers to the hot wallet within an optional time range.
   * Used by the reconciler to detect orphans.
   */
  listInboundSince(assetSymbol: string, sinceMs: number): Promise<OnChainTransfer[]>;
}
