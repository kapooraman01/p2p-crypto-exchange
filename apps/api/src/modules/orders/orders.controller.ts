import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { KycRequiredGuard } from '../../common/auth/kyc-required.guard';
import { CurrentUser, AuthUser } from '../../common/auth/current-user.decorator';
import { ValidatedZodPipe } from '../../common/pipes/zod-body.pipe';
import { OrdersService } from './orders.service';
import { ProofService } from './proof.service';
import {
  CreateOrderDto,
  CreateOrderSchema,
  MarkPaidDto,
  MarkPaidSchema,
  ProofUploadDto,
  ProofUploadSchema,
} from './orders.dto';
import { OrderStatus } from '@prisma/client';

@UseGuards(JwtAuthGuard)
@Controller('orders')
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly proof: ProofService,
  ) {}

  @Get()
  list(@CurrentUser() me: AuthUser, @Query('status') status?: string) {
    const s = status && Object.values(OrderStatus).includes(status as OrderStatus)
      ? (status as OrderStatus)
      : undefined;
    return this.orders.listForUser(me.id, { status: s });
  }

  @Get(':id')
  get(@CurrentUser() me: AuthUser, @Param('id') id: string) {
    return this.orders.getWithAccess(id, me.id, me.role);
  }

  @UseGuards(KycRequiredGuard)
  @Throttle({ short: { limit: 30, ttl: 60_000 } })
  @Post()
  create(
    @CurrentUser() me: AuthUser,
    @Body(new ValidatedZodPipe(CreateOrderSchema)) dto: CreateOrderDto,
  ) {
    return this.orders.create(me.id, dto);
  }

  @Post(':id/accept')
  accept(@CurrentUser() me: AuthUser, @Param('id') id: string) {
    return this.orders.accept(id, me.id);
  }

  @Post(':id/mark-paid')
  markPaid(
    @CurrentUser() me: AuthUser,
    @Param('id') id: string,
    @Body(new ValidatedZodPipe(MarkPaidSchema)) dto: MarkPaidDto,
  ) {
    return this.orders.markPaid(id, me.id, dto.proofKey ?? null);
  }

  @Post(':id/release')
  release(@CurrentUser() me: AuthUser, @Param('id') id: string) {
    return this.orders.release(id, me.id);
  }

  @Post(':id/cancel')
  cancel(@CurrentUser() me: AuthUser, @Param('id') id: string) {
    return this.orders.cancel(id, me.id);
  }

  // ---------- Payment proof ----------

  @Post(':id/proof/upload-url')
  async proofUploadUrl(
    @CurrentUser() me: AuthUser,
    @Param('id') id: string,
    @Body(new ValidatedZodPipe(ProofUploadSchema)) dto: ProofUploadDto,
  ) {
    return this.proof.createUploadUrl(id, me.id, dto);
  }

  @Get(':id/proof/download-url')
  async proofDownloadUrl(@CurrentUser() me: AuthUser, @Param('id') id: string) {
    return this.proof.createDownloadUrl(id, me.id, me.role);
  }
}
