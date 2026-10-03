import { z } from 'zod';

export const answerSchema = z.object({
  expectedVersion: z.number().int().positive(),
  answer: z.string().trim().min(1).max(4000),
});

export const decisionSchema = z.object({
  expectedVersion: z.number().int().positive(),
  decision: z.enum(['allow', 'deny']),
  reason: z.string().trim().max(1000).optional(),
});
