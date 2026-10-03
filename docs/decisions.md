# 技術判断

## 2026-10-03: ローカル専用モックを最初に作る

認証・ライセンス・API契約が未確認の提供元には接続しない。実Provider APIはすべて無効。画面のモック操作はAPI、PostgreSQL、Outbox Workerを経由し、Genspark相当の手動枠は保存/コピー/自己申告だけを扱う。

## 2026-10-03: Next.js App Router + PostgreSQL + pg

既存アプリがないためTypeScriptの単一Webアプリを選択。Prismaではなく`pg`と明示SQLを採用し、CHECK制約、部分ユニークインデックス、行ロック、advisory lockを直接テスト可能にする。DB migrationは小規模なversion表とSQLで管理し、ORMを追加しない。

## 2026-10-03: Next.js 16.3.8へ更新

初回固定版Next.js 15.5.9に監査指摘があり、15系の修正版でもPostCSS指摘が残った。npm auditが修正済みと示したNext.js 16.3.8へ移行。Node 24とReact 19.1の互換性を確認し、本番ビルドを実行した。

## 2026-10-03: Vitest 5.0.3へ更新

Vitest 3.2.4/3.2.7に既知のmockerパストラバーサル指摘が残り、修正版Vitest 5.0.3とNode 24の互換性を確認して更新。`npm audit`で全依存0件を確認。

## 未採用

Tailwind、Prisma、SSEの外部broker、実提供元SDK、Entra IDは初期段階では追加しない。SSEはDBイベントを通知し、スナップショット再取得で復元する。外部接続のライセンスや課金は発生させない。
