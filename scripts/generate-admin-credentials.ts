// ローカル管理者アカウント（緊急ログイン・break-glass）の認証情報を作成する（#106）。
// IdP が使用できない緊急時以外は AGENTSTACK_EMERGENCY_LOGIN_ENABLED を設定しないこと。
// 使い方:
//   npm run auth:generate -- <username>
//   ADMIN_PASSWORD='...' npm run auth:generate -- <username>
// 出力された環境変数を .env.local（本番はシークレットストア）に設定する。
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
console.log('# 緊急ログインは上記シークレット設定後、緊急時にのみ有効化する:');
console.log('#AGENTSTACK_EMERGENCY_LOGIN_ENABLED=true');
