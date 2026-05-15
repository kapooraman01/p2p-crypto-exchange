import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { KycModule } from '../kyc/kyc.module';
import { AuthModule } from '../auth/auth.module';
import { WalletTransferModule } from '../wallet-transfer/wallet-transfer.module';

@Module({
  imports: [KycModule, AuthModule, WalletTransferModule],
  controllers: [AdminController],
})
export class AdminModule {}
