import { expect, test, type Page } from '@playwright/test';

async function openManualDraft(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();
  await page.locator('.slot-card').filter({ hasText: '検証・レビュー' }).click();
  return page.getByRole('dialog');
}

test('a concurrent manual handoff save is offered as a draft to adopt, not a silent overwrite or a permanent conflict', async ({ page }) => {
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

  // 未保存稿のまま保存しても CAS が 409 で止める＝B の稿は静かに上書きされない。
  await dialogA.getByRole('button', { name: '保存', exact: true }).click();
  await expect(dialogA.getByText('Handoff changed; reload before continuing')).toBeVisible();

  // 取り込むと稿と版が同時に前進し、同じ画面で保存し直せる（409 が恒久化しない）。
  await dialogA.getByRole('button', { name: '取り込む' }).click();
  await expect(dialogA.getByLabel('返信案')).toHaveValue(draftB);
  await dialogA.getByLabel('返信案').fill(`${draftB}（Aが追記）`);
  await dialogA.getByRole('button', { name: '保存', exact: true }).click();
  await expect(dialogA.getByText('返信案をDBへ保存しました。外部へは送信していません。')).toBeVisible();
});
