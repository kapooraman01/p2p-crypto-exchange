/**
 * Resets the database to a clean baseline for the E2E test.
 *
 * - Deletes orders, ads, disputes, chat rooms/messages, withdrawals,
 *   deposits, ledger transactions, wallet activity, deposit addresses
 *   and user accounts (account balances).
 * - Keeps users, assets, fiat currencies, payment methods, hot wallets,
 *   system accounts.
 * - Re-creates fresh AVAILABLE/ESCROW user accounts after the wipe so
 *   the wallet endpoints have something to return.
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('Resetting transactional state...');

  // Order matters because of FKs.
  await prisma.chatMessage.deleteMany({});
  await prisma.chatMember.deleteMany({});
  await prisma.chatRoom.deleteMany({});
  await prisma.notification.deleteMany({});
  await prisma.dispute.deleteMany({});
  await prisma.order.deleteMany({});
  await prisma.adPaymentMethod.deleteMany({});
  await prisma.ad.deleteMany({});
  await prisma.withdrawal.deleteMany({});
  await prisma.deposit.deleteMany({});
  await prisma.orphanDeposit.deleteMany({});
  await prisma.chainTx.deleteMany({});
  await prisma.userDepositAddress.deleteMany({});
  await prisma.walletActivity.deleteMany({});
  await prisma.ledgerEntry.deleteMany({});
  await prisma.ledgerTransaction.deleteMany({});
  await prisma.account.deleteMany({});

  console.log('Re-seeding zero-balance user accounts...');
  const users = await prisma.user.findMany({ where: { role: 'USER' } });
  const assets = await prisma.asset.findMany({});
  for (const u of users) {
    for (const a of assets) {
      await prisma.account.create({
        data: { ownerKind: 'USER', ownerUserId: u.id, assetId: a.id, accountKind: 'AVAILABLE' },
      });
      await prisma.account.create({
        data: { ownerKind: 'USER', ownerUserId: u.id, assetId: a.id, accountKind: 'ESCROW' },
      });
    }
  }
  console.log('Done.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
