import { z } from 'zod';

const decimalString = z.string().regex(/^\d+(\.\d+)?$/);

export const CreateOrderSchema = z.object({
  adId: z.string().uuid(),
  fiatAmount: decimalString,
  paymentMethodId: z.string().uuid().optional(),
});
export type CreateOrderDto = z.infer<typeof CreateOrderSchema>;

export const MarkPaidSchema = z.object({
  proofKey: z.string().min(1).optional(),
});
export type MarkPaidDto = z.infer<typeof MarkPaidSchema>;

export const ProofUploadSchema = z.object({
  contentType: z
    .string()
    .regex(/^(image\/(png|jpeg|jpg|webp)|application\/pdf)$/i, 'Only image/* or PDF allowed'),
  filename: z.string().min(1).max(128).optional(),
});
export type ProofUploadDto = z.infer<typeof ProofUploadSchema>;
