// PH10/G3: kill switch。AGENTSTACK_KILL_SWITCH=1|true でランタイム側の
// 自動処理（ワーカーの claim・新規 Session 起動）だけを止める。
// 人間の判断 API（interaction 回答・判断）は常に通過させる
// （稼働時間上限の二層強制と同じ思想: 停止は自動進行にのみ作用）。
export function killSwitchActive(): boolean {
  const value = process.env.AGENTSTACK_KILL_SWITCH;
  return value === '1' || value === 'true';
}
