import { NextResponse } from 'next/server';

// Issue #159(f): web の liveness endpoint（ACA の liveness probe 用）。
// プロセス存活のみを示し、DB・認証・kill switch に依存せず常に 200 を返す。
// 停止状態（kill switch 発動）の監視は worker の /health（503）が担当するため、
// この endpoint は意図的に状態を評価しない（liveness と状態監視の分離）。
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ status: 'live' });
}