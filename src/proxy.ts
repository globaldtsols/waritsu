// Issue #85: 失効状態の中央集権強制（Next 16 Proxy。旧 middleware は v16 で非推奨・改名）。
// 署名検証・期限検証は従来どおり各ルート（getLocalActor）が行う。ここが補完するのは
// 「レジストリ（auth_sessions）で失効済み・未登録の sid」の拒否のみ。
//
// 設計方針（Artifact「Auth Hardening Design 85」D2）:
// - matcher は API とトップページのみ。それ以外は通す（静的ファイル・他 API への影響なし）。
// - fail-closed: レジストリ到達不能（DB 障害）時も失効判定を行えずリクエストを拒否する。
//   ただし障害は一時的なため Cookie は消去しない（復旧後に同じセッションを再利用でき、
//   DB 障害だけで全ユーザーが予期せずログアウトしない）。
// - API: 失効・未登録 → 401＋Cookie 消去／レジストリ障害 → 503（Cookie は保持）。
//   ページ（/）: forwarded request から Cookie を除去して再レンダー（ログイン画面）。
//   レジストリ障害時はレスポンスで Cookie を消去しない。
// - 期限切れトークン（exp 超過）は sessionTokenDetails が null を返し、
//   各ルートの 401 に任せる（レジストリ参照なし＝DB 障害時にページ全体を落とさない）。
import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE_NAME, clearedSessionCookie, sessionTokenDetails } from '@/server/auth';
import { isSessionActive } from '@/server/session-registry';

export async function proxy(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return NextResponse.next();

  const details = sessionTokenDetails(token);
  // 署名不正・期限切れは下流（getLocalActor / ページ側）が未認証として処理する。
  if (!details) return NextResponse.next();

  let registryReachable = true;
  let active = false;
  if (details.sid) {
    try {
      active = await isSessionActive(details.sid);
    } catch (error) {
      // DB 到達不能: 失効判定を行えない → fail-closed で拒否するが、
      // 一時的障害なので Cookie は消さない（503 / ページは Cookie 除去のみ）。
      registryReachable = false;
      console.error('[proxy] session registry check failed', { message: error instanceof Error ? error.message : String(error) });
    }
  }
  // sid を持たない（legacy トークン）ものは registry 未登録と同じく fail-closed。
  if (active) return NextResponse.next();

  if (request.nextUrl.pathname.startsWith('/api/')) {
    const response = NextResponse.json(
      registryReachable
        ? { error: 'Session is no longer valid. Sign in again.' }
        : { error: 'Session verification is temporarily unavailable' },
      { status: registryReachable ? 401 : 503 },
    );
    // 失効確定時だけ Cookie を消去する。レジストリ障害時は保持し再試行を許す。
    if (registryReachable) response.headers.set('Set-Cookie', clearedSessionCookie());
    return response;
  }

  // ページ: forwarded request からセッション Cookie を除去する。
  // page.tsx（SSR）は Cookie を見つけず LoginForm を表示する。
  // レスポンスでの Cookie 消去は失効確定時のみ（障害時は復旧後に同一セッションを再利用できる）。
  const headers = new Headers(request.headers);
  const remaining = (headers.get('cookie') ?? '')
    .split(';')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0 && !entry.startsWith(`${SESSION_COOKIE_NAME}=`));
  if (remaining.length > 0) headers.set('cookie', remaining.join('; '));
  else headers.delete('cookie');
  const pageResponse = NextResponse.next({ request: { headers } });
  if (registryReachable) pageResponse.headers.set('Set-Cookie', clearedSessionCookie());
  return pageResponse;
}

export const config = {
  // matcher はビルド時静的解析のため定数でなければならない。
  matcher: ['/api/v1/:path*', '/'],
};
