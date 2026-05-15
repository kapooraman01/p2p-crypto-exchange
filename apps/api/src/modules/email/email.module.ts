import { Global, Module } from '@nestjs/common';
import { EnvService } from '../../common/config/env.service';
import { EmailService } from './email.service';
import { EMAIL_PROVIDER, EmailProvider } from './email.types';
import { MockEmailProvider } from './mock-email.provider';
import { SmtpEmailProvider } from './smtp-email.provider';

@Global()
@Module({
  providers: [
    MockEmailProvider,
    SmtpEmailProvider,
    {
      provide: EMAIL_PROVIDER,
      inject: [EnvService, MockEmailProvider, SmtpEmailProvider],
      useFactory: (env: EnvService, mock: MockEmailProvider, smtp: SmtpEmailProvider): EmailProvider => {
        const provider = env.get('EMAIL_PROVIDER');
        if (provider === 'smtp' && env.get('SMTP_HOST')) return smtp;
        return mock;
      },
    },
    EmailService,
  ],
  exports: [EmailService],
})
export class EmailModule {}
