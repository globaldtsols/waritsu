import { expect, test, type Page } from '@playwright/test';

async function openManualDraft(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();
  await page.locator('.slot-card').filter({ hasText: '検証・レビュー' }).click();
  return page.getByRole('dialog');
}

test('a concurrent manual handoff save is offered as a draft to adopt, and dismissing it resurfaces instead of trapping on 409', async ({ page }) => {
  const draftA = 'Aウィンドウで作成中の未保存稿です。';
  const draftB = 'Bウィンドウが保存した最新の稿です。';

  // A は稿を入力するが保存しない（未保存編集を保有したままにする）。
  const dialogA = await openManualDraft(page);
  await dialogA.getByLabel('返信案').fill(draftA);

  const pageB = await page.context().newPage();
  const dialogB = await openManualDraft(pageB);
  await dialogB.getByLabel('返信案').fill(draftB);
  await dialogB.getByRole('button', { name: '保存', exact: true }).click();
  await expect(dialogB.getByText('返信案をDBへ保存しました。外部へは送信していません。')).toBeVisible();
  await pageB.close();

  // A の未保存編集は保持されたまま、B の稿は preview として提示される。
  await expect(dialogA.getByLabel('サーバー上の最新の稿')).toHaveValue(draftB);
  await expect(dialogA.getByLabel('返信案')).toHaveValue(draftA);

  // 「自分の稿を保持」＝その版の破棄。preview は消えるが書き込める版にはならないため、
  // 保存は 409 で拒否され、破棄が解けて preview が同じ画面で戻る＝409 が恒久化しない。
  await dialogA.getByRole('button', { name: '自分の稿を保持' }).click();
  await expect(dialogA.getByLabel('サーバー上の最新の稿')).toBeHidden();
  await dialogA.getByRole('button', { name: '保存', exact: true }).click();
  await expect(dialogA.getByText('表示中の稿がサーバー版より古いため保存が拒否されました')).toBeVisible();
  await expect(dialogA.getByLabel('サーバー上の最新の稿')).toHaveValue(draftB);

  // 破棄後も未保存稿のまま保存すれば CAS が 409 で止める（原因別 notice は #15）。B の稿は静かに上書きされない。
  await dialogA.getByRole('button', { name: '保存', exact: true }).click();
  await expect(dialogA.getByLabel('返信案')).toHaveValue(draftA);
  await expect.poll(async () => {
    const dashboard = await (await page.request.get('/api/v1/dashboard')).json();
    return dashboard.slots.find((slot: { label: string }) => slot.label === '検証・レビュー')?.manualHandoff?.draftText;
  }).toBe(draftB);

  // 取り込むと稿と版が同時に前進し、同じ画面で保存し直せる。
  await dialogA.getByRole('button', { name: '取り込む' }).click();
  await expect(dialogA.getByLabel('返信案')).toHaveValue(draftB);
  await dialogA.getByLabel('返信案').fill(`${draftB}（Aが追記）`);
  await dialogA.getByRole('button', { name: '保存', exact: true }).click();
  await expect(dialogA.getByText('返信案をDBへ保存しました。外部へは送信していません。')).toBeVisible();
});
