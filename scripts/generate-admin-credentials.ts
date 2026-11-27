// 暫定管理者アカウントの認証情報を作成する（#48 Entra OIDC 連携までの過渡措置）。
// 使い方:
//   npm run auth:generate -- <username>
//   ADMIN_PASSWORD='...' npm run auth:generate -- <username>
// 出力された2つの環境変数を .env.local（本番はシークレットストア）に設定する。
import { randomBytes } from 'node:crypto';
import { hashAdminPassword } from '../src/server/auth';

const username = process.argv[2] ?? process.env.AGENTSTACK_ADMIN_USERNAME ?? 'admin';
const password = process.env.ADMIN_PASSWORD ?? randomBytes(24).toString('base64url');

console.log(`AGENTSTACK_ADMIN_USERNAME=${username}`);
console.log(`AGENTSTACK_ADMIN_PASSWORD_HASH=${hashAdminPassword(password)}`);
console.log('');
console.log(`# 一時パスワード（この画面で保管し、他の場所へ貼らないでください）: ${password}`);
console.log('# セッション署名用シークレット（1回生成して永続設定）:');
console.log(`AGENTSTACK_SESSION_SECRET=${randomBytes(32).toString('base64url')}`);
