import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { EnvService } from '../../common/config/env.service';
import { EmailProvider, SendEmailInput } from './email.types';

@Injectable()
export class SmtpEmailProvider implements EmailProvider, OnModuleInit {
  private readonly logger = new Logger('EmailProvider:SMTP');
  private transporter: nodemailer.Transporter | null = null;

  constructor(private readonly env: EnvService) {}

  onModuleInit(): void {
    const host = this.env.get('SMTP_HOST');
    const port = this.env.get('SMTP_PORT');
    const user = this.env.get('SMTP_USER');
    const pass = this.env.get('SMTP_PASS');
    if (!host || !port || !user || !pass) {
      this.logger.warn('SMTP credentials missing; SmtpEmailProvider will throw on send.');
      return;
    }
    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    });
  }

  async send(input: SendEmailInput): Promise<void> {
    if (!this.transporter) {
      throw new Error('SMTP not configured (SMTP_HOST/PORT/USER/PASS).');
    }
    await this.transporter.sendMail({
      from: this.env.get('SMTP_FROM'),
      to: input.to,
      subject: input.subject,
      text: input.text,
      html: input.html,
    });
  }
}
