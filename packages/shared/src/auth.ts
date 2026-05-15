import { z } from 'zod';

export const UsernameSchema = z
  .string()
  .min(3)
  .max(24)
  .regex(/^[a-zA-Z0-9_]+$/, 'Letters, digits, and underscores only');

export const PasswordSchema = z
  .string()
  .min(8, 'Minimum 8 characters')
  .max(128);

// We use a lenient regex (rather than Zod's `.email()`) so dev addresses like
// `alice@local` are valid. Production strictness can be tightened later.
export const EmailSchema = z
  .string()
  .min(3)
  .max(254)
  .regex(/^[^\s@]+@[^\s@]+$/i, 'Invalid email')
  .transform((s) => s.toLowerCase());

export const SignupDtoSchema = z.object({
  email: EmailSchema,
  username: UsernameSchema,
  displayName: z.string().min(1).max(64),
  password: PasswordSchema,
});
export type SignupDto = z.infer<typeof SignupDtoSchema>;

export const LoginDtoSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1),
});
export type LoginDto = z.infer<typeof LoginDtoSchema>;

export const ForgotPasswordDtoSchema = z.object({
  email: EmailSchema,
});
export type ForgotPasswordDto = z.infer<typeof ForgotPasswordDtoSchema>;

export const ResetPasswordDtoSchema = z.object({
  token: z.string().min(1),
  password: PasswordSchema,
});
export type ResetPasswordDto = z.infer<typeof ResetPasswordDtoSchema>;

export const VerifyTotpDtoSchema = z.object({
  code: z.string().regex(/^\d{6}$/),
});
export type VerifyTotpDto = z.infer<typeof VerifyTotpDtoSchema>;

export type UserRole = 'USER' | 'ADMIN';

export type MeResponse = {
  id: string;
  email: string;
  username: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  totpEnabled: boolean;
  kycStatus: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
};
