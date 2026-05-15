import { z } from 'zod';

export type KycStatus = 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';

export const StartKycDtoSchema = z.object({
  fullName: z.string().min(1).max(128),
  country: z.string().min(2).max(64),
  documentRef: z.string().min(1).max(256).optional(),
});
export type StartKycDto = z.infer<typeof StartKycDtoSchema>;

export type KycRecordResponse = {
  status: KycStatus;
  provider: string;
  updatedAt: string;
  rejectionReason?: string | null;
};
