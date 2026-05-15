import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { AdsService } from './ads.service';
import { CreateAdSchema, ListAdsQuerySchema, UpdateAdSchema } from './ads.dto';
import { ZodBody, ValidatedZodPipe } from '../../common/pipes/zod-body.pipe';
import { CurrentUser, AuthUser } from '../../common/auth/current-user.decorator';

@Controller('ads')
export class AdsController {
  constructor(private readonly ads: AdsService) {}

  @Get('marketplace')
  marketplace(@Query() query: any) {
    const parsed = new ValidatedZodPipe(ListAdsQuerySchema).transform(query);
    return this.ads.listMarketplace(parsed);
  }

  @Get('mine')
  mine(@CurrentUser() user: AuthUser) {
    return this.ads.listMine(user.id);
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.ads.get(id);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body(ZodBody(CreateAdSchema)) body: any) {
    return this.ads.create(user.id, body);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(ZodBody(UpdateAdSchema)) body: any,
  ) {
    return this.ads.update(user.id, id, body);
  }

  @Post(':id/close')
  closeViaPost(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.ads.closeAndRefund(user.id, id);
  }

  @Delete(':id')
  close(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.ads.closeAndRefund(user.id, id);
  }
}
