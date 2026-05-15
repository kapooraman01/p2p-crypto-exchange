import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const payload = exception.getResponse();
      if (typeof payload === 'string') {
        res.status(status).json({ statusCode: status, message: payload });
        return;
      }
      res.status(status).json({ statusCode: status, ...(payload as object) });
      return;
    }

    const err = exception as Error;
    this.logger.error(`Unhandled error: ${err?.message}`, err?.stack);
    res.status(500).json({
      statusCode: 500,
      message: 'Internal server error',
      reasonCode: 'INTERNAL',
    });
  }
}
