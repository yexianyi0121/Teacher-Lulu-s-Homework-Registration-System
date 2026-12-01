import { expect, test } from '@playwright/test';
import { createSheet, setDate, typeCell } from './v3-fixtures';

test('空态：新建前不显示学生网格，只有醒目的「新建登记」', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('.empty-cta');

  await expect(page.locator('.cell')).toHaveCount(0);
  await expect(page.getByLabel('作业内容')).toHaveValue('');
  await expect(page.getByLabel('作业内容')).toHaveAttribute('readonly', '');
  await expect(page.getByLabel('修改表名')).toHaveCount(0);

  await page.locator('.empty-cta-btn').click();
  await page.getByLabel('登记表名称').fill('第一次登记');
  await page.getByRole('button', { name: '创建登记表' }).click();

  await expect(page.locator('.cell')).toHaveCount(50);
  await expect(page.getByLabel('作业内容')).toHaveValue('第一次登记');
  await expect(page.getByRole('button', { name: '修改表名' })).toBeVisible();
});

test('修改表名：保留已录数据；同名被拒绝', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('.empty-cta');

  await createSheet(page, '原始名称');
  await typeCell(page, 1, ['1']);
  await expect(page.locator('[data-no="1"]')).toContainText('A+');

  // 改名：数据保留
  await page.getByLabel('修改表名').click();
  await page.getByLabel('登记表名称').fill('改名后');
  await page.getByRole('button', { name: '保存表名' }).click();
  await expect(page.getByLabel('作业内容')).toHaveValue('改名后');
  await expect(page.locator('[data-no="1"]')).toContainText('A+');

  // 再建一张，然后尝试改成同名 → 拒绝
  await createSheet(page, '另一张');
  await page.getByLabel('修改表名').click();
  await page.getByLabel('登记表名称').fill('改名后');
  await page.getByRole('button', { name: '保存表名' }).click();
  await expect(page.locator('.field-error')).toContainText('同名');
  await page.getByRole('button', { name: '取消' }).click();
  await expect(page.getByLabel('作业内容')).toHaveValue('另一张');
});

test('历史日期该类型没有表时，同样显示新建按钮', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('.empty-cta');

  await setDate(page, '2020-01-02');
  await expect(page.locator('.empty-cta')).toBeVisible();
  await expect(page.locator('.cell')).toHaveCount(0);
  await expect(page.getByLabel('作业内容')).toHaveValue('');
});

test('每周自动存档：有数据后出现在设置里，并能恢复', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('.empty-cta');

  await createSheet(page, '周存档测试');
  await typeCell(page, 1, ['1']);
  await page.waitForTimeout(1200); // 等自动保存 + 周存档

  await page.locator('button[title="设置"]').click();
  await expect(page.getByText('每周自动存档（本机，保留最近 12 周）')).toBeVisible();
  await expect(page.getByRole('button', { name: '选择自动保存文件夹' })).toBeVisible();

  // 手动再存一次，确保本周条目存在
  await page.getByRole('button', { name: '立即存档本周' }).click();
  await expect(page.locator('[data-section="weekly"] .history-list li')).toHaveCount(1);

  // 恢复该周存档 → 数据仍在
  await page.locator('[data-section="weekly"] .history-list li').getByRole('button', { name: '恢复' }).click();
  await page.getByRole('button', { name: '恢复该周存档' }).click();
  // 恢复后会自动关闭设置并回到当天那张表
  await expect(page.locator('[data-no="1"]')).toContainText('A+', { timeout: 15000 });
});

test('同一天手动选昨天补登记：不会被跨天逻辑跳回今天', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('.empty-cta');

  const d = new Date();
  d.setDate(d.getDate() - 1);
  const yesterday = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  await setDate(page, yesterday);
  await createSheet(page, '补登记');
  await expect(page.getByLabel('日期')).toHaveValue(yesterday);
  await expect(page.getByLabel('作业内容')).toHaveValue('补登记');

  // 模拟窗口重新聚焦 / 每分钟检查（修复前这里会被跳回今天）
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(800);

  await expect(page.getByLabel('日期')).toHaveValue(yesterday);
  await expect(page.getByLabel('作业内容')).toHaveValue('补登记');
});

test('日期保护：选未来日期要二次确认；「昨天」一键正确', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('.empty-cta');

  const d = new Date();
  const iso = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  const today = iso(d);
  const yesterday = new Date(d); yesterday.setDate(d.getDate() - 1);
  const future = new Date(d); future.setDate(d.getDate() + 30);

  const box = page.getByLabel('日期');
  await box.fill(iso(future));
  await expect(page.getByText('选择的是未来日期')).toBeVisible();
  await page.getByRole('button', { name: '取消' }).click();
  await expect(box).toHaveValue(today);

  await box.click();
  await page.getByRole('button', { name: '昨天' }).click();
  await expect(box).toHaveValue(iso(yesterday));
});
