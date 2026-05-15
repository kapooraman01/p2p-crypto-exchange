import { Controller, Get } from '@nestjs/common';
import { Public } from '../../common/auth/roles.decorator';
import { PaymentMethodsService } from './payment-methods.service';

@Public()
@Controller('payment-methods')
export class PaymentMethodsController {
  constructor(private readonly service: PaymentMethodsService) {}

  @Get()
  list() {
    return this.service.list();
  }
}
