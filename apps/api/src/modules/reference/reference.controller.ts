import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { Public } from '../../common/auth/roles.decorator';

@Public()
@Controller('reference')
export class ReferenceController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('fiat-currencies')
  fiats() {
    return this.prisma.fiatCurrency.findMany({ where: { isActive: true } });
  }

  @Get('assets')
  assets() {
    return this.prisma.asset.findMany({
      where: { isActive: true },
      select: { id: true, symbol: true, name: true, chain: true, decimals: true, minConfirmations: true },
    });
  }
}
