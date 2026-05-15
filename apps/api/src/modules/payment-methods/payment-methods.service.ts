import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';

interface FieldSchema {
  type: 'object';
  properties: Record<string, { type: string; label?: string; format?: string }>;
  required?: string[];
}

@Injectable()
export class PaymentMethodsService {
  constructor(private readonly prisma: PrismaService) {}

  list() {
    return this.prisma.paymentMethod.findMany({
      where: { isActive: true },
      orderBy: { displayName: 'asc' },
    });
  }

  async getOrThrow(id: string) {
    const pm = await this.prisma.paymentMethod.findUnique({ where: { id } });
    if (!pm || !pm.isActive) {
      throw new BadRequestException({
        message: 'Payment method not found',
        reasonCode: 'PAYMENT_METHOD_NOT_FOUND',
      });
    }
    return pm;
  }

  validateFields(schema: FieldSchema, fields: Record<string, any>): void {
    if (!schema?.properties) {
      throw new BadRequestException('Payment method schema invalid');
    }
    for (const required of schema.required || []) {
      const value = fields[required];
      if (value === undefined || value === null || String(value).trim() === '') {
        throw new BadRequestException({
          message: `Missing required field: ${required}`,
          reasonCode: 'PAYMENT_FIELD_MISSING',
        });
      }
    }
    for (const [key, value] of Object.entries(fields)) {
      const def = schema.properties[key];
      if (!def) {
        throw new BadRequestException({
          message: `Unknown field: ${key}`,
          reasonCode: 'PAYMENT_FIELD_UNKNOWN',
        });
      }
      if (def.type === 'string' && typeof value !== 'string') {
        throw new BadRequestException({
          message: `Field ${key} must be a string`,
          reasonCode: 'PAYMENT_FIELD_TYPE',
        });
      }
    }
  }
}
