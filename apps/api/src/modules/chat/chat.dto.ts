import { z } from 'zod';

export const SendMessageSchema = z.object({
  body: z.string().min(1).max(2000),
  attachmentKey: z.string().min(1).max(256).optional(),
});
export type SendMessageDto = z.infer<typeof SendMessageSchema>;
