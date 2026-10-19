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
