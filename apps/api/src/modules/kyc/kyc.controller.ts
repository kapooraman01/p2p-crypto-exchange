import { Body, Controller, Get, Post } from '@nestjs/common';
import { StartKycDtoSchema } from '@exchange/shared';
import { KycService } from './kyc.service';
import { ZodBody } from '../../common/pipes/zod-body.pipe';
import { CurrentUser, AuthUser } from '../../common/auth/current-user.decorator';

@Controller('kyc')
export class KycController {
  constructor(private readonly kyc: KycService) {}

  @Get('me')
  status(@CurrentUser() user: AuthUser) {
    return this.kyc.getStatusForUser(user.id);
  }

  @Post('start')
  start(@CurrentUser() user: AuthUser, @Body(ZodBody(StartKycDtoSchema)) dto: any) {
    return this.kyc.start(user.id, dto);
  }
}
