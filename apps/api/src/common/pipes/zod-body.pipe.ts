import { BadRequestException, PipeTransform, ArgumentMetadata, Injectable } from '@nestjs/common';
import { ZodSchema } from 'zod';

export function ZodBody<T>(schema: ZodSchema<T>) {
  @Injectable()
  class Pipe implements PipeTransform {
    transform(value: unknown, metadata: ArgumentMetadata) {
      if (metadata.type !== 'body') return value;
      const result = schema.safeParse(value);
      if (!result.success) {
        throw new BadRequestException({
          message: 'Invalid request body',
          reasonCode: 'INVALID_BODY',
          details: result.error.issues,
        });
      }
      return result.data;
    }
  }
  return new Pipe();
}

@Injectable()
export class ValidatedZodPipe<T> implements PipeTransform {
  constructor(private readonly schema: ZodSchema<T>) {}
  transform(value: unknown) {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new BadRequestException({
        message: 'Invalid request',
        reasonCode: 'INVALID_BODY',
        details: result.error.issues,
      });
    }
    return result.data;
  }
}
