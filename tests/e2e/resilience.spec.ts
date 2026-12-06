import { expect, test, type Page } from '@playwright/test';

// PH6 リグレッション: #9（入力草稿の保持）・#10（SSE 差分反映）・#15（409 原因別の案内）。

const DECISIONS_ROUTE = '**/api/v1/interactions/*/decisions';
const MANUAL_HANDOFFS_ROUTE = '**/api/v1/manual-handoffs';
const DASHBOARD_ROUTE = '**/api/v1/dashboard';
const DASHBOARD_PATH = '/api/v1/dashboard';
const MANUAL_HANDOFFS_PATH = '/api/v1/manual-handoffs';

async function openManualDraft(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();
  await page.locator('.slot-card').filter({ hasText: '検証・レビュー' }).click();
  return page.getByRole('dialog');
}

// #9: 判断送信が 503 で失敗した後、ダイアログを閉じて開き直しても入力内容が復元される。
// （従来は閉じた時点でローカル state が消え、開き直すと空になっていた。）
// 使う interaction は dashboard.spec が消費しない budget のもの。
test('failed decision input survives closing and reopening the dialog', async ({ page }) => {
  const reason = '#9検証: 失敗した判断理由は閉じて開き直しても残ります。';
  await page.route(DECISIONS_ROUTE, (route) => route.fulfill({
    status: 503,
    contentType: 'application/json',
    body: JSON.stringify({ error: 'サービス利用不可（E2E注入）' }),
  }));

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();

  const item = page.locator('.queue-item').filter({ hasText: '予算上限の確認' });
  await item.getByRole('button', { name: '判断する' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('判断理由（任意）').fill(reason);
  await dialog.getByRole('button', { name: '5 ACUを承認する' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'サービス利用不可（E2E注入）' })).toBeVisible();
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await expect(dialog).toBeHidden();

  await item.getByRole('button', { name: '判断する' }).click();
  await expect(page.getByRole('dialog').getByLabel('判断理由（任意）')).toHaveValue(reason);

  // 復元された内容のまま送信できれば完了する。
  await page.unroute(DECISIONS_ROUTE);
  await page.getByRole('dialog').getByRole('button', { name: '5 ACUを承認する' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  // 成功後は同一 interaction は「処理中」の無効ボタンになり、開き直しできない。
  // ワーカー処理→SSE 反映の遅延で CI では 5s 超があるため猶予を広げる（#47/#49 の e2e flake）。
  // #54: ワーカーの resolved 遷移が UI の responding 描画より先に反映されると項目が
  // queue から消失し（element(s) not found）、無効ボタンが残らないため、
  // 「処理中」無効ボタンと queue からの消失のいずれかの終端を許容する。
  // 不変条件: 判断送信後の最終状態は「終端状態への到達」（無効ボタン or queue 消失）のみを
  // 主張する。中間状態（responding）は競合でスキップされ得るためあえて主張しない。
  await expect
    .poll(async () => {
      if ((await item.count()) === 0) return true;
      const processing = item.getByRole('button', { name: '処理中' });
      return (await processing.count()) > 0 && (await processing.first().isDisabled());
    }, { timeout: 20000 })
    .toBe(true);
});

// #9: ダッシュボード↔企画・要件の view 切替（コンポーネントの unmount）でも
// 未送信の目的・制約入力と改訂欄の草稿が失われない。
test('workflow inputs survive switching views away and back', async ({ page }) => {
  const goal = '#9検証: view切替後も入力が残ること';
  const constraints = 'view切替テスト用の制約です。';
  await page.goto('/');

  await page.getByRole('button', { name: '企画・要件' }).click();
  await page.getByLabel('目的').fill(goal);
  await page.getByLabel('制約').fill(constraints);

  await page.getByRole('button', { name: '作業キュー' }).click();
  await expect(page.getByLabel('目的')).toHaveCount(0);

  await page.getByRole('button', { name: '企画・要件' }).click();
  await expect(page.getByLabel('目的')).toHaveValue(goal);
  await expect(page.getByLabel('制約')).toHaveValue(constraints);
});

// #10: 別リクエストで作られた handoff save が、ページリロードなしにタイムラインへ
// SSE 差分として反映される。dashboard 全体取得を 503 で塞いでいるため、
// 表示された行は全体再取得では説明できず、diff 適用の専有証明になる。
test('handoff save from another window reaches the timeline via SSE without reload', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();

  const dashboard = await (await page.request.get(DASHBOARD_PATH)).json();
  const manualSlot = dashboard.slots.find((slot: { label: string }) => slot.label === '検証・レビュー');
  const expectedVersion = manualSlot?.manualHandoff?.version ?? 0;

  const rows = page.locator('.activity-message').filter({ hasText: '手動返信案をDBへ保存' });
  const initialRows = await rows.count();

  await page.route(DASHBOARD_ROUTE, (route) => route.fulfill({
    status: 503,
    contentType: 'application/json',
    body: JSON.stringify({ error: '全体取得はE2E注入で塞ぎます' }),
  }));

  const response = await page.request.post(MANUAL_HANDOFFS_PATH, {
    headers: { 'Idempotency-Key': 'e2e-sse-live-save' },
    data: { sessionId: manualSlot.session.id, action: 'save', expectedVersion, draftText: '#10検証: SSE差分で届く稿です。' },
  });
  // ここで保存自体が失敗していないことを確定させる（従来は glob を URL に誤用し 404 だった）。
  expect(response.ok()).toBe(true);

  // 全体取得が塞がれている間、増えた行は update イベントの差分適用でしか説明できない。
  await expect(rows).toHaveCount(initialRows + 1, { timeout: 10000 });

  await page.unroute(DASHBOARD_ROUTE);
  // 全体取得を戻すと収斂し、稿自体がDBに保存済みであること（デバウンス済みリロード待ち）。
  await expect.poll(async () => {
    const after = await (await page.request.get(DASHBOARD_PATH)).json();
    return after.slots.find((slot: { label: string }) => slot.label === '検証・レビュー')?.manualHandoff?.draftText;
  }).toBe('#10検証: SSE差分で届く稿です。');
});

// #15: CAS 競合と無関係な 409（解放済み）を「競合・取り込み」 wording にせず、
// 原因に応じた日本語案内を表示する。
test('non-CAS 409 shows the cause-specific notice, not the adopt-your-draft wording', async ({ page }) => {
  await page.route(MANUAL_HANDOFFS_ROUTE, (route) => route.fulfill({
    status: 409,
    contentType: 'application/json',
    body: JSON.stringify({ error: 'Session is already released' }),
  }));

  const dialog = await openManualDraft(page);
  await dialog.getByLabel('返信案').fill('#15検証: 解放済みセッションへの保存。');
  await dialog.getByRole('button', { name: '保存', exact: true }).click();

  await expect(dialog.getByText('このセッションは解放済みのため、返信案を保存できません。')).toBeVisible();
  await expect(dialog.getByText('表示中の稿がサーバー版より古いため保存が拒否されました')).toBeHidden();
});
