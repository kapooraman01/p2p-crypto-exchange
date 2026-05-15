import { z } from 'zod';

const optionalString = () =>
  z
    .string()
    .transform((v) => (v.trim() === '' ? undefined : v.trim()))
    .optional();

// `z.coerce.boolean()` is a footgun: Boolean('false') === true. This helper
// honours "true"/"1"/"yes"/"on" and treats anything else (including "false",
// "0", "", "no") as false.
const envBoolean = (defaultValue: boolean) =>
  z
    .union([z.boolean(), z.string()])
    .transform((v) => {
      if (typeof v === 'boolean') return v;
      const s = v.trim().toLowerCase();
      if (['true', '1', 'yes', 'on'].includes(s)) return true;
      if (['false', '0', 'no', 'off', ''].includes(s)) return false;
      return defaultValue;
    })
    .default(defaultValue);

export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().positive().default(3001),
  API_PUBLIC_URL: z.string().url().default('http://localhost:3001'),
  WEB_PUBLIC_URL: z.string().url().default('http://localhost:3000'),
  COOKIE_DOMAIN: z.string().default('localhost'),
  COOKIE_SECURE: envBoolean(false),

  DATABASE_URL: z.string().min(1),

  REDIS_HOST: z.string().default('localhost'),
  REDIS_PORT: z.coerce.number().int().positive().default(6379),

  JWT_ACCESS_SECRET: z.string().min(16),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  JWT_REFRESH_SECRET: z.string().min(16),
  JWT_REFRESH_TTL_SECONDS: z.coerce.number().int().positive().default(2592000),

  GOOGLE_OAUTH_CLIENT_ID: optionalString(),
  GOOGLE_OAUTH_CLIENT_SECRET: optionalString(),
  GOOGLE_OAUTH_CALLBACK_URL: z
    .string()
    .url()
    .default('http://localhost:3001/auth/google/callback'),

  EMAIL_PROVIDER: z.enum(['mock', 'smtp']).default('mock'),
  SMTP_HOST: optionalString(),
  SMTP_PORT: z
    .union([z.coerce.number().int().positive(), z.literal('').transform(() => undefined)])
    .optional(),
  SMTP_USER: optionalString(),
  SMTP_PASS: optionalString(),
  SMTP_FROM: z.string().default('P2P Exchange <no-reply@example.com>'),

  KYC_PROVIDER: z.enum(['mock', 'sumsub']).default('mock'),
  KYC_MOCK_MODE: z.enum(['auto', 'admin']).default('auto'),
  KYC_AUTO_APPROVE_DELAY_MS: z.coerce.number().int().nonnegative().default(5000),

  S3_ENDPOINT: z.string().default('http://localhost:9000'),
  S3_REGION: z.string().default('us-east-1'),
  S3_ACCESS_KEY: z.string().default('minioadmin'),
  S3_SECRET_KEY: z.string().default('minioadmin'),
  S3_BUCKET: z.string().default('exchange'),
  S3_FORCE_PATH_STYLE: envBoolean(true),

  DATA_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'DATA_ENCRYPTION_KEY must be 32 bytes hex (64 chars)'),

  MAX_OPEN_ORDERS_PER_USER: z.coerce.number().int().positive().default(5),
  ORDER_BUYER_PAY_TIMEOUT_MS: z.coerce.number().int().positive().default(30 * 60 * 1000),
  ORDER_SELLER_RELEASE_TIMEOUT_MS: z.coerce.number().int().positive().default(30 * 60 * 1000),

  MOCK_CHAIN_CONFIRMATION_INTERVAL_MS: z.coerce.number().int().positive().default(5000),
  MOCK_CHAIN_CONFIRMATION_STEP: z.coerce.number().int().positive().default(1),
});

export type Env = z.infer<typeof EnvSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = EnvSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}
