import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/auth/current-user.decorator';
import { ValidatedZodPipe } from '../../common/pipes/zod-body.pipe';
import { DisputesService } from './disputes.service';
import {
  AssignDisputeDto,
  AssignDisputeSchema,
  OpenDisputeDto,
  OpenDisputeSchema,
  ResolveDisputeDto,
  ResolveDisputeSchema,
} from './disputes.dto';
import { DisputeResolution } from '@prisma/client';

@UseGuards(JwtAuthGuard)
@Controller()
export class DisputesController {
  constructor(private readonly disputes: DisputesService) {}

  // User-facing: open a dispute on your order
  @Post('orders/:orderId/dispute')
  open(
    @CurrentUser() me: AuthUser,
    @Param('orderId') orderId: string,
    @Body(new ValidatedZodPipe(OpenDisputeSchema)) dto: OpenDisputeDto,
  ) {
    return this.disputes.open(orderId, me.id, dto.reason);
  }

  // Admin: list disputes
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  @Get('admin/disputes')
  list(@Query('resolution') resolution?: string) {
    const r =
      resolution && Object.values(DisputeResolution).includes(resolution as DisputeResolution)
        ? (resolution as DisputeResolution)
        : undefined;
    return this.disputes.listAll({ resolution: r });
  }

  // Admin: get one
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  @Get('admin/disputes/:id')
  get(@Param('id') id: string) {
    return this.disputes.getById(id);
  }

  // Admin: assign
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  @Post('admin/disputes/:id/assign')
  assign(
    @CurrentUser() me: AuthUser,
    @Param('id') id: string,
    @Body(new ValidatedZodPipe(AssignDisputeSchema)) dto: AssignDisputeDto,
  ) {
    return this.disputes.assign(id, me.id, dto.assignedToId);
  }

  // Admin: resolve
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  @Post('admin/disputes/:id/resolve')
  resolve(
    @CurrentUser() me: AuthUser,
    @Param('id') id: string,
    @Body(new ValidatedZodPipe(ResolveDisputeSchema)) dto: ResolveDisputeDto,
  ) {
    return this.disputes.resolve(id, me.id, dto.resolution, dto.notes);
  }
}
