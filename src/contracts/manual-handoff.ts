import { z } from 'zod';

export const manualHandoffSchema = z.object({
  sessionId: z.string().min(1).max(100),
  action: z.enum(['save', 'copy', 'report_applied']),
  expectedVersion: z.number().int().nonnegative(),
  draftText: z.string().trim().min(1).max(4000),
});
