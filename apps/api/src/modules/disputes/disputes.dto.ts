import { z } from 'zod';

export const OpenDisputeSchema = z.object({
  reason: z.string().min(3).max(500),
});
export type OpenDisputeDto = z.infer<typeof OpenDisputeSchema>;

export const AssignDisputeSchema = z.object({
  assignedToId: z.string().uuid(),
});
export type AssignDisputeDto = z.infer<typeof AssignDisputeSchema>;

export const ResolveDisputeSchema = z.object({
  resolution: z.enum(['RELEASED_TO_BUYER', 'REFUNDED_TO_SELLER']),
  notes: z.string().max(500).optional(),
});
export type ResolveDisputeDto = z.infer<typeof ResolveDisputeSchema>;
