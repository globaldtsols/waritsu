import { z } from 'zod';

const text = z.string().trim().min(1).max(4000);

export const artifactContentSchema = z.object({
  summary: text,
  items: z.array(z.string().trim().min(1).max(1000)).max(20).default([]),
  assumptions: z.array(z.string().trim().min(1).max(1000)).max(20).default([]),
});
export type ArtifactContent = z.infer<typeof artifactContentSchema>;

// Generated drafts add prefixes ("REQ-1: ", "制約: "), so inputs leave room for them.
export const EXECUTIVE_GOAL_MAX = 4000 - 'REQ-1: '.length;
export const EXECUTIVE_CONSTRAINTS_MAX = 1000 - '制約: '.length;

export const executiveMessageSchema = z.object({
  goal: z.string().trim().min(1).max(EXECUTIVE_GOAL_MAX),
  constraints: z.string().trim().max(EXECUTIVE_CONSTRAINTS_MAX).default(''),
});

// Derived requirements prefix the summary with "REQ-1: ", so revisions leave room for it.
export const REVISION_SUMMARY_MAX = 4000 - 'REQ-1: '.length;

export const artifactVersionSchema = z.object({
  expectedLatestVersion: z.number().int().positive(),
  content: artifactContentSchema.extend({ summary: z.string().trim().min(1).max(REVISION_SUMMARY_MAX) }),
});

export const artifactDecisionSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  reason: z.string().trim().max(1000).default(''),
});

export const deriveSchema = z.object({
  target: z.enum(['development_requirement', 'tasks']),
});

export const taskCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  priority: z.enum(['高', '中', '低']),
  requirementVersionId: z.string().min(1).max(120),
  acceptanceCriteria: text,
  assigneeRole: z.enum(['pdm', 'pm', 'engineer', 'reviewer']),
  dependsOn: z.array(z.string().min(1).max(120)).max(20).default([]),
});

export const taskDependencySchema = z.object({
  dependsOnTaskId: z.string().min(1).max(120),
});

export const taskReviewSchema = z.object({
  result: z.enum(['pass', 'fail']),
  evidence: text,
});

export const mockTicketUpdateSchema = z.object({
  ticketId: z.string().regex(/^DEMO-\d{3}$/),
  status: z.enum(['open', 'in_progress', 'done']),
  comment: z.string().trim().max(500).default(''),
}).strict();

export const toolCallProposalSchema = z.object({
  toolName: z.string().min(1).max(80),
  arguments: z.record(z.string(), z.unknown()),
  faultInjection: z.enum(['none', 'outcome_unknown']).default('none'),
});

// PH9（Issue #8・AT13）: Adapter 契約フックによる子エージェント発生報告。
export const childAgentReportSchema = z.object({
  childRef: z.string().trim().min(1).max(200),
  childKind: z.string().trim().min(1).max(100),
}).strict();

export const agentDefinitionSchema = z.object({
  role: z.enum(['executive', 'pdm', 'pm', 'engineer', 'reviewer']),
  instructions: text,
  model: z.string().trim().min(1).max(80),
  allowedTools: z.array(z.string().min(1).max(80)).max(10).default([]),
  allowedChildAgents: z.array(z.string().min(1).max(100)).max(10).default([]),
  maxToolCalls: z.number().int().min(0).max(20),
  // P12（Issue #81）: 承認有効期限（分）。未指定時はルートが APPROVAL_TTL_DEFAULT_MINUTES（240）
  // を明示 INSERT する。DB 列既定値 240（migration 014）は他書き込み経路の最終防衛。
  approvalTtlMinutes: z.number().int().min(1).max(1440).optional(),
  // P13: 未指定時は role から導出（engineer のみ code_development）。非 engineer が
  // マトリクスの長いセルに既定で転び込むことを防ぐ（Issue #68 CTO レビュー対応）。
  workType: z.enum(['code_development', 'non_code_development']).optional(),
}).transform((v) => ({
  ...v,
  workType: v.workType ?? (v.role === 'engineer' ? ('code_development' as const) : ('non_code_development' as const)),
}));
