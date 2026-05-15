export const KYC_PROVIDER = Symbol('KYC_PROVIDER');

export interface StartKycInput {
  userId: string;
  fullName: string;
  country: string;
  documentRef?: string;
}

export interface KycProvider {
  start(input: StartKycInput): Promise<{ status: 'PENDING' | 'APPROVED'; externalRef: string }>;
}
