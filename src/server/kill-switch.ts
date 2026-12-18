// PH10/G3: kill switch。AGENTSTACK_KILL_SWITCH=1|true でランタイム側の
// 自動処理（ワーカーの claim・新規 Session 起動）だけを止める。
// 人間の判断 API（interaction 回答・判断）は常に通過させる
// （稼働時間上限の二層強制と同じ思想: 停止は自動進行にのみ作用）。
export function killSwitchActive(): boolean {
  const value = process.env.AGENTSTACK_KILL_SWITCH;
  return value === '1' || value === 'true';
}

// Issue #159(b): 停止状態を共有ストレージ（DB の kill_switch_state singleton 行）で
// 評価する。ACA revision の重複起動を想定し、起動直後と実行前（claim 前・
// provider 呼び出し前・新規 Session 起動前）に判定する。
// - env（killSwitchActive）は「常に停止」のローカル即時オーバーライド: env=1|true なら
//   DB 読取りなしで停止。env では DB フラグを解除できない（解除は共有ストレージでのみ、
//   全 replica に反映される）。
// - DB 読取りに失敗した場合も停止側（fail-closed）に倒す: 「止めたのに動き続ける」
//   （NFR02 破損）を最も避ける。DB 障害時は claim 自体も成立しないため実質的な
//   可用性損失はない。
export type KillSwitchQuery = (text: string, values?: unknown[]) => Promise<{ rows: Array<{ active: boolean }> }>;

export async function killSwitchHalted(query: KillSwitchQuery): Promise<boolean> {
  if (killSwitchActive()) return true;
  try {
    const result = await query('SELECT active FROM kill_switch_state WHERE id = TRUE');
    return result.rows[0]?.active === true;
  } catch (error) {
    console.error('kill switch state read failed; treating as halted (fail-closed):', error);
    return true;
  }
}
