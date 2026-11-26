import { expect, test } from '@playwright/test';

test('artifact approvals gate task planning and upstream changes block downstream work', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '企画・要件' }).click();
  await page.getByLabel('目的').fill('問い合わせ対応フローを改善する');
  await page.getByLabel('制約').fill('デモデータのみ');
  await page.getByRole('button', { name: '草案を作成' }).click();

  const plan = page.getByRole('article', { name: /^企画 / });
  const business = page.getByRole('article', { name: /^業務要求 / });
  await expect(plan).toContainText('v1 · 承認待ち');
  await expect(business).toContainText('v1 · 承認待ち');

  await business.getByRole('button', { name: '承認' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Upstream artifact versions must be approved first' })).toBeVisible();

  await plan.getByRole('button', { name: '承認' }).click();
  await expect(plan).toContainText('承認済み');
  await business.getByRole('button', { name: '承認' }).click();
  await expect(business).toContainText('承認済み');
  await business.getByRole('button', { name: '開発要件を作成（PdM）' }).click();

  const requirement = page.getByRole('article', { name: /^開発要件 / });
  await expect(requirement).toContainText('v1 · 承認待ち');
  await expect(requirement.getByRole('button', { name: 'Taskを作成（PM）' })).toHaveCount(0);
  await requirement.getByRole('button', { name: '承認' }).click();
  await requirement.getByRole('button', { name: 'Taskを作成（PM）' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Taskと依存関係を作成しました' })).toBeVisible();

  await page.getByRole('button', { name: '作業キュー' }).click();
  const verificationTask = page.locator('.task-row').filter({ hasText: '検証: 問い合わせ対応フローを改善する' });
  await expect(verificationTask).toContainText('依存 1件');
  await verificationTask.getByRole('button').click();
  await expect(page.getByRole('status').filter({ hasText: 'Task dependencies are not completed' })).toBeVisible();

  await page.getByRole('button', { name: '企画・要件' }).click();
  await business.getByRole('button', { name: '改訂版を追加' }).click();
  await page.getByLabel('改訂内容').fill('BR-1: 問い合わせ対応フローを改善し、一次回答時間を短縮する');
  await page.getByRole('button', { name: '版を保存' }).click();
  await expect(business).toContainText('v2 · 承認待ち');
  await expect(requirement).toContainText('上流変更');

  await page.getByRole('button', { name: '作業キュー' }).click();
  await expect(verificationTask).toContainText('上流成果物が変更されました');
  await expect(verificationTask).toContainText('ブロック');
  await page.reload();
  await page.getByRole('button', { name: '作業キュー' }).click();
  await expect(verificationTask).toContainText('ブロック');
});

// #5: 送信失敗後も入力内容は保持され、同じ内容の再試行は同じ Idempotency-Key で再送される。
// サーバーに届いたのに失敗が見えた場合、再試行はサーバー側の再送（idempotent replay）になり草案は二重にならない。

const MESSAGES_ROUTE = '**/api/v1/executive/messages';
const VERSION_DECISIONS_ROUTE = '**/api/v1/artifact-versions/*/decisions';

async function openWorkflowAndDraft(page: import('@playwright/test').Page, goal: string) {
  await page.goto('/');
  await page.getByRole('button', { name: '企画・要件' }).click();
  await page.getByLabel('目的').fill(goal);
  await page.getByLabel('制約').fill('デモデータのみ');
  await page.getByRole('button', { name: '草案を作成' }).click();
}

test('server failure keeps the draft input and the same-content retry succeeds', async ({ page }) => {
  const goal = '503障害で入力内容が失われないこと（#5検証）';
  let inject = true;
  await page.route(MESSAGES_ROUTE, async (route) => {
    if (inject) {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'サービス利用不可（E2E注入）' }),
      });
      return;
    }
    await route.continue();
  });
  await openWorkflowAndDraft(page, goal);

  await expect(page.getByRole('status').filter({ hasText: 'サービス利用不可（E2E注入）' })).toBeVisible();
  await expect(page.getByLabel('目的')).toHaveValue(goal);
  await expect(page.getByLabel('制約')).toHaveValue('デモデータのみ');

  inject = false;
  await page.getByRole('button', { name: '草案を作成' }).click();
  await expect(page.getByRole('status').filter({ hasText: '企画・業務要求の草案を保存しました。承認してください。' })).toBeVisible();
  await expect(page.getByLabel('目的')).toHaveValue('');

  const drafted = page.getByRole('article').filter({ hasText: goal });
  await expect(drafted).toHaveCount(2);

  // 承認 API が 409 を返してもトースト表示にとどまり、UI は壊れずに後続操作が可能。
  await page.route(VERSION_DECISIONS_ROUTE, async (route) => {
    await route.fulfill({
      status: 409,
      contentType: 'application/json',
      body: JSON.stringify({ error: '別の人による更新がありました（E2E注入）' }),
    });
  });
  const plan = page.getByRole('article', { name: /^企画 / }).filter({ hasText: goal });
  await plan.getByRole('button', { name: '承認' }).click();
  await expect(page.getByRole('status').filter({ hasText: '別の人による更新がありました（E2E注入）' })).toBeVisible();
  await expect(plan).toContainText('承認待ち');

  await page.unroute(VERSION_DECISIONS_ROUTE);
  await plan.getByRole('button', { name: '承認' }).click();
  await expect(page.getByRole('status').filter({ hasText: '成果物の版を承認しました。' })).toBeVisible();
  await expect(plan).toContainText('承認済み');
});

test('a submission that reached the server is replayed on retry without duplicating drafts', async ({ page }) => {
  const goal = 'サーバー到達後の失敗で二重草案にならないこと（#5検証）';
  let failView = true;
  await page.route(MESSAGES_ROUTE, async (route) => {
    if (failView) {
      // サーバーには届いて草案が作られるが、クライアントには失敗として見せる。
      await route.fetch();
      await route.fulfill({
        status: 502,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Bad gateway（クライアント側視点のE2E注入）' }),
      });
      return;
    }
    await route.continue();
  });
  await openWorkflowAndDraft(page, goal);

  await expect(page.getByRole('status').filter({ hasText: 'Bad gateway（クライアント側視点のE2E注入）' })).toBeVisible();
  await expect(page.getByLabel('目的')).toHaveValue(goal);
  const drafted = page.getByRole('article').filter({ hasText: goal });
  await expect(drafted).toHaveCount(2);

  // 同じ内容のまま再試行 → 同じ Idempotency-Key → サーバーは再送（replayed:true・200）で新規作成しない。
  await page.unroute(MESSAGES_ROUTE);
  await page.getByRole('button', { name: '草案を作成' }).click();
  await expect(page.getByRole('status').filter({ hasText: '同じ操作はすでに受け付け済みです。' })).toBeVisible();
  await expect(drafted).toHaveCount(2);
});

test('network failure keeps the draft input and reports a connection error', async ({ page }) => {
  const goal = '接続断で入力内容が失われないこと（#5検証）';
  await page.route(MESSAGES_ROUTE, (route) => route.abort());
  await openWorkflowAndDraft(page, goal);

  await expect(page.getByRole('status').filter({ hasText: '接続できませんでした' })).toBeVisible();
  await expect(page.getByLabel('目的')).toHaveValue(goal);
  await expect(page.getByRole('article').filter({ hasText: goal })).toHaveCount(0);

  await page.unroute(MESSAGES_ROUTE);
  await page.getByRole('button', { name: '草案を作成' }).click();
  await expect(page.getByRole('status').filter({ hasText: '企画・業務要求の草案を保存しました。承認してください。' })).toBeVisible();
  await expect(page.getByRole('article').filter({ hasText: goal })).toHaveCount(2);
});
