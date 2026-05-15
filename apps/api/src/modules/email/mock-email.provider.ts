import { Injectable, Logger } from '@nestjs/common';
import { promises as fs } from 'fs';
import { join } from 'path';
import { EmailProvider, SendEmailInput } from './email.types';

@Injectable()
export class MockEmailProvider implements EmailProvider {
  private readonly logger = new Logger('EmailProvider:Mock');
  private readonly outDir = join(process.cwd(), 'tmp', 'sent-emails');

  async send(input: SendEmailInput): Promise<void> {
    this.logger.log(
      `--- MOCK EMAIL ---\n  to: ${input.to}\n  subject: ${input.subject}\n  body:\n${input.text}\n--- END ---`,
    );
    try {
      await fs.mkdir(this.outDir, { recursive: true });
      const filename = `${Date.now()}-${input.to.replace(/[^a-z0-9]/gi, '_')}.txt`;
      await fs.writeFile(
        join(this.outDir, filename),
        `To: ${input.to}\nSubject: ${input.subject}\n\n${input.text}\n\nHTML:\n${input.html ?? ''}`,
      );
    } catch (err) {
      this.logger.warn(`Failed to write mock email file: ${(err as Error).message}`);
    }
  }
}
