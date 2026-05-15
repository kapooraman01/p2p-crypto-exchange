/* eslint-disable no-console */
import { PrismaClient, ChainKind, AccountOwnerKind, AccountKind, KycStatus, UserRole } from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();

async function ensureAccount(
  ownerKind: AccountOwnerKind,
  ownerUserId: string | null,
  assetId: string,
  accountKind: AccountKind,
) {
  const existing = await prisma.account.findFirst({
    where: { ownerKind, ownerUserId, assetId, accountKind },
  });
  if (existing) return existing;
  return prisma.account.create({
    data: { ownerKind, ownerUserId, assetId, accountKind },
  });
}

async function main() {
  console.log('Seeding...');

  // ----- Fiat currencies -----
  const fiats = [
    { code: 'USD', name: 'US Dollar', symbol: '$' },
    { code: 'INR', name: 'Indian Rupee', symbol: '\u20B9' },
    { code: 'EUR', name: 'Euro', symbol: '\u20AC' },
  ];
  for (const f of fiats) {
    await prisma.fiatCurrency.upsert({
      where: { code: f.code },
      update: {},
      create: f,
    });
  }

  // ----- Payment methods -----
  const paymentMethods = [
    {
      code: 'BANK_TRANSFER',
      displayName: 'Bank Transfer',
      fieldSchema: {
        type: 'object',
        properties: {
          bankName: { type: 'string', label: 'Bank name' },
          accountHolder: { type: 'string', label: 'Account holder name' },
          accountNumber: { type: 'string', label: 'Account number / IBAN' },
          ifscOrSwift: { type: 'string', label: 'IFSC / SWIFT code' },
        },
        required: ['bankName', 'accountHolder', 'accountNumber'],
      },
    },
    {
      code: 'UPI',
      displayName: 'UPI (India)',
      fieldSchema: {
        type: 'object',
        properties: {
          vpa: { type: 'string', label: 'UPI VPA (e.g. name@bank)' },
          payeeName: { type: 'string', label: 'Payee name' },
        },
        required: ['vpa'],
      },
    },
    {
      code: 'PAYPAL',
      displayName: 'PayPal',
      fieldSchema: {
        type: 'object',
        properties: {
          email: { type: 'string', format: 'email', label: 'PayPal email' },
        },
        required: ['email'],
      },
    },
    {
      code: 'WISE',
      displayName: 'Wise',
      fieldSchema: {
        type: 'object',
        properties: {
          email: { type: 'string', format: 'email', label: 'Wise email' },
        },
        required: ['email'],
      },
    },
    {
      code: 'CASH',
      displayName: 'Cash (in-person)',
      fieldSchema: {
        type: 'object',
        properties: {
          city: { type: 'string', label: 'City' },
          notes: { type: 'string', label: 'Meeting notes' },
        },
        required: ['city'],
      },
    },
  ];
  for (const pm of paymentMethods) {
    await prisma.paymentMethod.upsert({
      where: { code: pm.code },
      update: { fieldSchema: pm.fieldSchema, displayName: pm.displayName },
      create: pm,
    });
  }

  // ----- Assets (simulated testnet) -----
  const assets = [
    {
      symbol: 'tETH',
      name: 'Test Ether',
      chain: ChainKind.EVM,
      decimals: 18,
      contractAddress: null as string | null,
      minConfirmations: 2,
    },
    {
      symbol: 'tUSDC',
      name: 'Test USDC',
      chain: ChainKind.EVM,
      decimals: 6,
      contractAddress: '0x0000000000000000000000000000000000000001',
      minConfirmations: 2,
    },
  ];
  const assetByCode: Record<string, string> = {};
  for (const a of assets) {
    const r = await prisma.asset.upsert({
      where: { symbol: a.symbol },
      update: {},
      create: a,
    });
    assetByCode[a.symbol] = r.id;
  }

  // ----- Hot wallet (singleton) -----
  let hotWallet = await prisma.hotWallet.findFirst();
  if (!hotWallet) {
    hotWallet = await prisma.hotWallet.create({ data: { label: 'primary' } });
  }
  await prisma.hotWalletAddress.upsert({
    where: { chain_address: { chain: ChainKind.EVM, address: '0xexchange0000000000000000000000000000hot' } },
    update: {},
    create: {
      hotWalletId: hotWallet.id,
      chain: ChainKind.EVM,
      address: '0xexchange0000000000000000000000000000hot',
    },
  });

  // Hot wallet accounts (one per asset) and system accounts.
  // Note: Prisma's @@unique with a nullable column doesn't compose into a
  // findUnique key, so we use findFirst + create here.
  for (const assetId of Object.values(assetByCode)) {
    await ensureAccount(AccountOwnerKind.HOT_WALLET, null, assetId, AccountKind.BALANCE);
    for (const accountKind of [
      AccountKind.DEPOSIT_PENDING,
      AccountKind.WITHDRAWAL_PENDING,
      AccountKind.FEE,
    ]) {
      await ensureAccount(AccountOwnerKind.SYSTEM, null, assetId, accountKind);
    }
  }

  // ----- Users -----
  const hashed = await argon2.hash('changeme');

  const admin = await prisma.user.upsert({
    where: { email: 'admin@local' },
    update: { passwordHash: hashed, role: UserRole.ADMIN },
    create: {
      email: 'admin@local',
      username: 'admin',
      displayName: 'Administrator',
      passwordHash: hashed,
      role: UserRole.ADMIN,
      isActive: true,
      kyc: { create: { status: KycStatus.APPROVED, provider: 'mock', decidedAt: new Date() } },
    },
  });

  for (const u of [
    { email: 'alice@local', username: 'alice', displayName: 'Alice' },
    { email: 'bob@local', username: 'bob', displayName: 'Bob' },
  ]) {
    await prisma.user.upsert({
      where: { email: u.email },
      update: { passwordHash: hashed },
      create: {
        ...u,
        passwordHash: hashed,
        role: UserRole.USER,
        isActive: true,
        kyc: { create: { status: KycStatus.APPROVED, provider: 'mock', decidedAt: new Date() } },
      },
    });
  }

  console.log('Seeded. Admin id:', admin.id);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
