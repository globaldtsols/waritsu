import { expect, test } from '@playwright/test';

test('question, approval, five-slot queue, termination evidence, and persistence', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'ダッシュボード' })).toBeVisible();
  await expect(page.locator('.slot-card')).toHaveCount(5);
  await expect(page.getByText('MOCK · ローカル')).toBeVisible();

  const questionItem = page.locator('.queue-item').filter({ hasText: '表示項目の確認' });
  const staleAnswer = await page.request.post('/api/v1/interactions/request-question/answers', {
    headers: { 'Idempotency-Key': 'e2e-stale-question-version' },
    data: { expectedVersion: 2, answer: '古い要求への回答' },
  });
  expect(staleAnswer.status()).toBe(409);
  await questionItem.getByRole('button', { name: '回答する' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '更新日時が新しい順' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '回答を送信' }).click();
  await expect(questionItem).toHaveCount(0);
  await expect(page.locator('.slot-card').filter({ hasText: '実装エンジニア' })).toHaveAttribute('data-state', 'running');
  await page.reload();
  await expect(page.locator('.slot-card')).toHaveCount(5);
  await expect(page.locator('.slot-card').filter({ hasText: '実装エンジニア' })).toHaveAttribute('data-state', 'running');

  const wrongAnswer = await page.request.post('/api/v1/interactions/request-permission/answers', {
    headers: { 'Idempotency-Key': 'e2e-permission-as-answer' },
    data: { expectedVersion: 1, answer: '許可します' },
  });
  expect(wrongAnswer.status()).toBe(409);

  const permissionItem = page.locator('.queue-item').filter({ hasText: '権限の確認' });
  await permissionItem.getByRole('button', { name: '判断する' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '許可する' }).click();
  await expect(permissionItem).toHaveCount(0);

  const reviewerSlot = page.locator('.slot-card').filter({ hasText: '検証・レビュー' });
  await expect(reviewerSlot).toContainText('Genspark · 手動確認');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await reviewerSlot.click();
  const manualDialog = page.getByRole('dialog');
  const draft = 'レビュー結果を確認しました。修正案を次の作業へ反映します。';
  await manualDialog.getByLabel('返信案').fill(draft);
  await manualDialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(manualDialog.getByText('返信案をDBへ保存しました。外部へは送信していません。')).toBeVisible();
  await manualDialog.getByRole('button', { name: 'コピー' }).click();
  await expect(manualDialog.getByText('クリップボードへコピーしました。配信成功を意味しません。')).toBeVisible();
  await manualDialog.getByRole('button', { name: '反映を申告' }).click();
  await expect(manualDialog.getByText('手動反映を自己申告として記録しました。外部での反映は未確認です。')).toBeVisible();
  await manualDialog.locator('.dialog-footer').getByRole('button', { name: '閉じる' }).click();

  const firstQueuedTask = page.locator('.task-row').filter({ hasText: 'アクセシビリティを検証する' });
  const secondQueuedTask = page.locator('.task-row').filter({ hasText: 'レビュー指摘を確認する' });
  await firstQueuedTask.getByRole('button', { name: 'キュー' }).click();
  await expect(page.getByText('稼働枠が埋まっているため、Taskをキューに保持しました。')).toBeVisible();
  await secondQueuedTask.getByRole('button', { name: 'キュー' }).click();
  await expect(page.getByText('稼働枠が埋まっているため、Taskをキューに保持しました。')).toBeVisible();
  await expect(secondQueuedTask).toContainText('キュー');

  const pmSlot = page.locator('.slot-card[aria-label="枠3 PMのセッション詳細"]');
  await expect(pmSlot).toContainText('実装作業を分解する');
  await pmSlot.click();
  await page.getByRole('dialog').getByRole('button', { name: 'モック終了を記録' }).click();
  await expect.poll(async () => {
    const response = await page.request.get('/api/v1/dashboard');
    const dashboard = await response.json();
    return dashboard.slots.find((slot: { label: string }) => slot.label === 'PM')?.session;
  }).toBeNull();
  await expect(firstQueuedTask.getByRole('button', { name: '開始' })).toBeVisible();
  await firstQueuedTask.getByRole('button', { name: '開始' }).click();
  await expect(pmSlot).toContainText('アクセシビリティを検証する');

  await secondQueuedTask.getByRole('button', { name: 'キュー' }).click();
  await expect(pmSlot).toContainText('アクセシビリティを検証する');
  await pmSlot.click();
  await page.getByRole('dialog').getByRole('button', { name: 'モック終了を記録' }).click();
  await expect.poll(async () => {
    const response = await page.request.get('/api/v1/dashboard');
    const dashboard = await response.json();
    return dashboard.tasks.find((task: { id: string }) => task.id === 'task-queue')?.status;
  }).toBe('review_pending');
  await expect(secondQueuedTask.getByRole('button', { name: '開始' })).toBeVisible();
  await secondQueuedTask.getByRole('button', { name: '開始' }).click();
  await expect(pmSlot).toContainText('レビュー指摘を確認する');
  await page.reload();
  await expect(page.locator('.slot-card')).toHaveCount(5);
  await expect(pmSlot).toContainText('レビュー指摘を確認する');
  await expect(page.getByText('未取得').first()).toBeVisible();
});
