import { z } from 'zod';

export const PaginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().optional(),
});
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export type Paginated<T> = {
  items: T[];
  nextCursor: string | null;
};

export type ApiError = {
  statusCode: number;
  message: string;
  reasonCode?: string;
  details?: unknown;
};
