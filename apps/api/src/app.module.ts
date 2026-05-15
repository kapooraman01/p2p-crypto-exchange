import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { LoggerModule } from 'nestjs-pino';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { AppConfigModule } from './common/config/config.module';
import { PrismaModule } from './common/prisma/prisma.module';
import { EnvService } from './common/config/env.service';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { EmailModule } from './modules/email/email.module';
import { KycModule } from './modules/kyc/kyc.module';
import { BlockchainModule } from './modules/blockchain/blockchain.module';
import { ExchangeWalletLedgerModule } from './modules/exchange-wallet-ledger/exchange-wallet-ledger.module';
import { TransactionValidationModule } from './modules/transaction-validation/transaction-validation.module';
import { WalletTransferModule } from './modules/wallet-transfer/wallet-transfer.module';
import { PaymentMethodsModule } from './modules/payment-methods/payment-methods.module';
import { AdsModule } from './modules/ads/ads.module';
import { OrdersModule } from './modules/orders/orders.module';
import { ChatModule } from './modules/chat/chat.module';
import { DisputesModule } from './modules/disputes/disputes.module';
import { EscrowModule } from './modules/escrow/escrow.module';
import { FeeModule } from './modules/fees/fee.module';
import { StorageModule } from './modules/storage/storage.module';
import { ReferenceModule } from './modules/reference/reference.module';
import { CryptoModule } from './common/crypto/crypto.module';
import { AdminModule } from './modules/admin/admin.module';

@Module({
  imports: [
    AppConfigModule,
    LoggerModule.forRoot({
      pinoHttp: {
        transport:
          process.env.NODE_ENV === 'production'
            ? undefined
            : { target: 'pino-pretty', options: { singleLine: true } },
        autoLogging: { ignore: (req: any) => req.url === '/health' },
        redact: ['req.headers.authorization', 'req.headers.cookie'],
      },
    }),
    PrismaModule,
    ThrottlerModule.forRoot([
      // Conservative MVP defaults; production should tune per-route.
      { name: 'short', ttl: 1000, limit: 20 },
      { name: 'medium', ttl: 60_000, limit: 300 },
    ]),
    BullModule.forRootAsync({
      inject: [EnvService],
      useFactory: (env: EnvService) => ({
        connection: {
          host: env.get('REDIS_HOST'),
          port: env.get('REDIS_PORT'),
        },
      }),
    }),
    CryptoModule,
    EmailModule,
    UsersModule,
    AuthModule,
    KycModule,
    BlockchainModule,
    ExchangeWalletLedgerModule,
    TransactionValidationModule,
    WalletTransferModule,
    PaymentMethodsModule,
    StorageModule,
    EscrowModule,
    FeeModule,
    AdsModule,
    OrdersModule,
    ChatModule,
    DisputesModule,
    ReferenceModule,
    AdminModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
