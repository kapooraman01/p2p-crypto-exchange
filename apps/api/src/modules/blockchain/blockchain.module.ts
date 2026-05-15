import { Global, Module } from '@nestjs/common';
import { MockChainProvider } from './mock-chain.provider';
import { BLOCKCHAIN_SERVICE } from './blockchain.types';

@Global()
@Module({
  providers: [
    MockChainProvider,
    { provide: BLOCKCHAIN_SERVICE, useExisting: MockChainProvider },
  ],
  exports: [BLOCKCHAIN_SERVICE, MockChainProvider],
})
export class BlockchainModule {}
