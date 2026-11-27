import { z } from 'zod';

// #15: manual-handoffs ルートが返す wire メッセージ。ルートと UI 原因判別の単一出典。
// stale は「リロード」ではなく「パネル上のサーバー稿を確認」へ言い換える（#15 リグレッション修正）。
export const MANUAL_HANDOFF_MESSAGES = {
  conflictKeyReuse: 'Idempotency-Key was already used with another payload',
  sessionNotFound: 'Session not found',
  unsupported: 'This slot does not use manual handoff',
  released: 'Session is already released',
  stale: 'Handoff changed; review the server draft in this panel before continuing',
  draftChanged: 'Save the current draft before copying or reporting it',
  notCopied: 'Copy the saved draft before reporting manual application',
} as const;

export const manualHandoffSchema = z.object({
  sessionId: z.string().min(1).max(100),
  action: z.enum(['save', 'copy', 'report_applied']),
  expectedVersion: z.number().int().nonnegative(),
  draftText: z.string().trim().min(1).max(4000),
});
