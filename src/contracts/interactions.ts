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

// HR13 (#61): 承認の取り消しは理由の記録が必須（空理由の取り消しを拒否するため trim 後 1 文字以上）。
export const revocationSchema = z.object({
  reason: z.string().trim().min(1).max(1000),
});
