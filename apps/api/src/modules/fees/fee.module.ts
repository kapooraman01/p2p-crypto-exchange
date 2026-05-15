import { Global, Module } from '@nestjs/common';
import { FeeService } from './fee.service';

@Global()
@Module({
  providers: [FeeService],
  exports: [FeeService],
})
export class FeeModule {}
