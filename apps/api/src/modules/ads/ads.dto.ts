import { z } from 'zod';

const decimalString = (msg = 'Expected decimal string') =>
  z.string().regex(/^\d+(\.\d+)?$/, msg);

export const AdPaymentMethodInputSchema = z.object({
  paymentMethodId: z.string().uuid(),
  fields: z.record(z.unknown()),
});

export const CreateAdSchema = z.object({
  kind: z.enum(['BUY', 'SELL']),
  assetSymbol: z.string().min(1),
  fiatCurrency: z.string().min(3).max(8),
  pricePerUnit: decimalString(),
  totalAmount: decimalString(),
  minOrderFiat: decimalString(),
  maxOrderFiat: decimalString(),
  terms: z.string().max(2000).optional(),
  paymentMethods: z.array(AdPaymentMethodInputSchema).min(1),
});
export type CreateAdDto = z.infer<typeof CreateAdSchema>;

export const UpdateAdSchema = z.object({
  pricePerUnit: decimalString().optional(),
  totalAmount: decimalString().optional(),
  minOrderFiat: decimalString().optional(),
  maxOrderFiat: decimalString().optional(),
  terms: z.string().max(2000).optional(),
  status: z.enum(['ACTIVE', 'PAUSED', 'CLOSED']).optional(),
});
export type UpdateAdDto = z.infer<typeof UpdateAdSchema>;

export const ListAdsQuerySchema = z.object({
  kind: z.enum(['BUY', 'SELL']).optional(),
  assetSymbol: z.string().optional(),
  fiatCurrency: z.string().optional(),
  paymentMethodId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListAdsQuery = z.infer<typeof ListAdsQuerySchema>;
