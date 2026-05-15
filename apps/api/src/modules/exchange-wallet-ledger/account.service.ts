import { Injectable } from '@nestjs/common';
import { AccountKind, AccountOwnerKind, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

export type Owner =
  | { kind: 'USER'; userId: string }
  | { kind: 'HOT_WALLET' }
  | { kind: 'SYSTEM' };

@Injectable()
export class AccountService {
  constructor(private readonly prisma: PrismaService) {}

  async getOrCreate(
    owner: Owner,
    assetId: string,
    accountKind: AccountKind,
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? this.prisma;
    const ownerKind: AccountOwnerKind =
      owner.kind === 'USER'
        ? AccountOwnerKind.USER
        : owner.kind === 'HOT_WALLET'
          ? AccountOwnerKind.HOT_WALLET
          : AccountOwnerKind.SYSTEM;
    const ownerUserId = owner.kind === 'USER' ? owner.userId : null;

    const existing = await client.account.findFirst({
      where: { ownerKind, ownerUserId, assetId, accountKind },
    });
    if (existing) return existing;
    return client.account.create({
      data: { ownerKind, ownerUserId, assetId, accountKind },
    });
  }
}
