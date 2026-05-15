import { Inject, Injectable } from '@nestjs/common';
import { EmailProvider, EMAIL_PROVIDER, SendEmailInput } from './email.types';

@Injectable()
export class EmailService {
  constructor(@Inject(EMAIL_PROVIDER) private readonly provider: EmailProvider) {}

  send(input: SendEmailInput): Promise<void> {
    return this.provider.send(input);
  }
}
