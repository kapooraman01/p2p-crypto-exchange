import { Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { ChainKind, ChainTxKind } from '@prisma/client';
import { Decimal } from 'decimal.js';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { EnvService } from '../../common/config/env.service';
import { BlockchainService, BroadcastResult, OnChainTransfer } from './blockchain.types';

/**
 * MockChainProvider implements BlockchainService entirely against database state
 * (ChainTx + ChainBalance). It provides deterministic, fast, reproducible "chain"
 * behaviour for the MVP and tests. A real provider (Sepolia via ethers) is a drop-in
 * replacement.
 *
 * Confirmation behaviour: every `MOCK_CHAIN_CONFIRMATION_INTERVAL_MS` we bump
 * each pending tx by `MOCK_CHAIN_CONFIRMATION_STEP`, up to a soft cap of 20.
 */
@Injectable()
export class MockChainProvider implements BlockchainService, OnModuleInit {
  private readonly logger = new Logger('Blockchain:Mock');
  private interval: NodeJS.Timeout | null = null;

  constructor(private readonly prisma: PrismaService, private readonly env: EnvService) {}

  onModuleInit(): void {
    const ms = this.env.get('MOCK_CHAIN_CONFIRMATION_INTERVAL_MS');
    this.interval = setInterval(() => this.tickConfirmations().catch(() => undefined), ms);
    this.logger.log(`Mock chain confirmation ticker running every ${ms}ms`);
  }

  private async getAsset(symbol: string) {
    const asset = await this.prisma.asset.findUnique({ where: { symbol } });
    if (!asset) throw new NotFoundException(`Unknown asset: ${symbol}`);
    return asset;
  }

  async getHotWalletAddress(assetSymbol: string): Promise<string> {
    const asset = await this.getAsset(assetSymbol);
    const addr = await this.prisma.hotWalletAddress.findFirst({
      where: { chain: asset.chain },
    });
    if (!addr) throw new NotFoundException('Hot wallet address not configured');
    return addr.address;
  }

  async getTransaction(assetSymbol: string, txHash: string): Promise<OnChainTransfer | null> {
    const tx = await this.prisma.chainTx.findUnique({ where: { txHash } });
    if (!tx) return null;
    const asset = await this.getAsset(assetSymbol);
    if (tx.assetId !== asset.id) return null;
    return {
      txHash: tx.txHash,
      fromAddress: tx.fromAddress,
      toAddress: tx.toAddress,
      amount: new Decimal(tx.amount.toString()),
      blockNumber: tx.blockNumber,
      confirmations: tx.confirmations,
    };
  }

  async getConfirmations(assetSymbol: string, txHash: string): Promise<number> {
    const tx = await this.getTransaction(assetSymbol, txHash);
    return tx?.confirmations ?? 0;
  }

  async getHotWalletBalance(assetSymbol: string): Promise<Decimal> {
    const asset = await this.getAsset(assetSymbol);
    const hotAddr = await this.getHotWalletAddress(assetSymbol);
    const row = await this.prisma.chainBalance.findUnique({
      where: { assetId_chain_address: { assetId: asset.id, chain: asset.chain, address: hotAddr } },
    });
    return new Decimal(row?.balance.toString() ?? '0');
  }

  async broadcastWithdrawal(input: {
    assetSymbol: string;
    toAddress: string;
    amount: Decimal;
  }): Promise<BroadcastResult> {
    const asset = await this.getAsset(input.assetSymbol);
    const hot = await this.getHotWalletAddress(input.assetSymbol);
    const txHash = '0x' + randomBytes(32).toString('hex');
    await this.prisma.$transaction(async (tx) => {
      await tx.chainTx.create({
        data: {
          assetId: asset.id,
          chain: asset.chain,
          txHash,
          fromAddress: hot,
          toAddress: input.toAddress,
          amount: input.amount.toFixed(),
          kind: ChainTxKind.OUTBOUND,
          confirmations: 0,
        },
      });
      const current = await tx.chainBalance.findUnique({
        where: { assetId_chain_address: { assetId: asset.id, chain: asset.chain, address: hot } },
      });
      const next = new Decimal(current?.balance.toString() ?? '0').minus(input.amount);
      await tx.chainBalance.upsert({
        where: { assetId_chain_address: { assetId: asset.id, chain: asset.chain, address: hot } },
        update: { balance: next.toFixed() },
        create: { assetId: asset.id, chain: asset.chain, address: hot, balance: next.toFixed() },
      });
    });
    return { txHash };
  }

  async listInboundSince(assetSymbol: string, sinceMs: number): Promise<OnChainTransfer[]> {
    const asset = await this.getAsset(assetSymbol);
    const hot = await this.getHotWalletAddress(assetSymbol);
    const rows = await this.prisma.chainTx.findMany({
      where: {
        assetId: asset.id,
        kind: ChainTxKind.INBOUND,
        toAddress: hot,
        createdAt: { gte: new Date(sinceMs) },
      },
    });
    return rows.map((tx) => ({
      txHash: tx.txHash,
      fromAddress: tx.fromAddress,
      toAddress: tx.toAddress,
      amount: new Decimal(tx.amount.toString()),
      blockNumber: tx.blockNumber,
      confirmations: tx.confirmations,
    }));
  }

  // ============================================================
  // Admin / dev helpers (used by the WalletTransfer "simulate deposit" endpoint)
  // ============================================================

  async simulateInboundDeposit(input: {
    assetSymbol: string;
    fromAddress: string;
    amount: Decimal;
  }): Promise<{ txHash: string }> {
    const asset = await this.getAsset(input.assetSymbol);
    const hot = await this.getHotWalletAddress(input.assetSymbol);
    const txHash = '0x' + randomBytes(32).toString('hex');
    await this.prisma.$transaction(async (tx) => {
      await tx.chainTx.create({
        data: {
          assetId: asset.id,
          chain: asset.chain as ChainKind,
          txHash,
          fromAddress: input.fromAddress,
          toAddress: hot,
          amount: input.amount.toFixed(),
          kind: ChainTxKind.INBOUND,
          confirmations: 0,
        },
      });
      const current = await tx.chainBalance.findUnique({
        where: { assetId_chain_address: { assetId: asset.id, chain: asset.chain, address: hot } },
      });
      const next = new Decimal(current?.balance.toString() ?? '0').plus(input.amount);
      await tx.chainBalance.upsert({
        where: { assetId_chain_address: { assetId: asset.id, chain: asset.chain, address: hot } },
        update: { balance: next.toFixed() },
        create: { assetId: asset.id, chain: asset.chain, address: hot, balance: next.toFixed() },
      });
    });
    this.logger.log(`Simulated inbound deposit ${txHash} (${input.amount.toFixed()} ${input.assetSymbol})`);
    return { txHash };
  }

  /** Run on a timer; bumps confirmations for non-final ChainTx rows. */
  private async tickConfirmations(): Promise<void> {
    const step = this.env.get('MOCK_CHAIN_CONFIRMATION_STEP');
    await this.prisma.chainTx.updateMany({
      where: { confirmations: { lt: 20 } },
      data: { confirmations: { increment: step } },
    });
  }
}
