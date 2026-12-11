import { createServer } from 'vite';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

// Some managed Windows environments deny the user-wide temp directory used by
// Playwright for browser artifacts. Keep test-only files inside the project so
// the UI check remains reproducible in those environments.
const playwrightTemp = resolve('.local/playwright-tmp');
await mkdir(playwrightTemp, { recursive: true });
process.env.TEMP = playwrightTemp;
process.env.TMP = playwrightTemp;
const { chromium, expect } = await import('@playwright/test');

const server = await createServer({ server: { port: 5174, strictPort: true } });
await server.listen();
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 960 },
  deviceScaleFactor: 1,
});
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
try {
  await mkdir('.local/screenshots', { recursive: true });
  await page.goto('http://127.0.0.1:5174/?demo=1');
  await page.getByRole('button', { name: '查看 山野之间.jpg', exact: true }).waitFor();
  await page.waitForFunction(() => [...document.images].every((image) => image.complete));
  await page.screenshot({ path: '.local/screenshots/library.png', fullPage: true });
  const cards = page.locator('.media-card');
  await cards.first().focus();
  await page.keyboard.press('Space');
  if (!(await cards.first().evaluate((card) => card.classList.contains('selected'))))
    throw new Error('Keyboard selection did not select the focused media card');
  await page.keyboard.press('Space');
  if (await cards.first().evaluate((card) => card.classList.contains('selected')))
    throw new Error('Keyboard selection did not clear the focused media card');
  const selectionButton = cards.first().getByRole('button', { name: /^选择 / });
  const openButton = cards.first().getByRole('button', { name: /^全屏查看 / });
  const viewer = page.getByRole('dialog', { name: '全屏查看素材' });
  await selectionButton.focus();
  await page.keyboard.press('Enter');
  await expect(cards.first()).toHaveAttribute('aria-pressed', 'true');
  await expect(viewer).toHaveCount(0);
  await selectionButton.focus();
  await page.keyboard.press('Space');
  await expect(cards.first()).toHaveAttribute('aria-pressed', 'false');
  await expect(viewer).toHaveCount(0);
  await openButton.focus();
  await page.keyboard.press('Enter');
  await expect(viewer).toBeVisible();
  await expect(cards.first()).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await openButton.focus();
  await page.keyboard.press('Space');
  await expect(viewer).toBeVisible();
  await expect(cards.first()).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await page.getByRole('combobox', { name: '排序方式' }).selectOption('newest');
  if (
    !(await page.locator('.media-card').last().getAttribute('aria-label'))?.includes(
      '微信保存图片.jpg',
    )
  )
    throw new Error('Unknown-dated media was not placed after dated media');
  await page.getByRole('button', { name: '查看 山野之间.jpg', exact: true }).click();
  await page.getByRole('heading', { name: '素材详情', exact: true }).waitFor();
  await page.getByText('2024.06.18 16:32:00', { exact: true }).waitFor();
  await page.screenshot({ path: '.local/screenshots/details.png', fullPage: true });
  await page.getByRole('button', { name: '查看 山野之间.jpg', exact: true }).dblclick();
  await page.getByRole('dialog', { name: '全屏查看素材' }).waitFor();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await page.getByRole('textbox', { name: '搜索素材' }).fill('森林');
  if ((await page.locator('.media-card').count()) !== 1)
    throw new Error('Search did not filter media');
  await page.getByRole('button', { name: '清空搜索' }).click();
  await page.getByRole('button', { name: /重复素材/ }).click();
  await page.getByRole('heading', { name: /重复组 01/ }).waitFor();
  await page.screenshot({ path: '.local/screenshots/duplicates.png', fullPage: true });
  await page.getByRole('button', { name: '保留这份' }).click();
  await page.getByRole('textbox', { name: '搜索重复素材' }).fill('没有此文件');
  await page.getByText('当前条件下没有重复分组，试试其他筛选。').waitFor();
  await page.getByRole('textbox', { name: '搜索重复素材' }).fill('海风');
  await page.getByRole('heading', { name: /重复组 01/ }).waitFor();
  await page
    .getByRole('group', { name: '重复分组筛选' })
    .getByRole('button', { name: /关联保护/ })
    .click();
  if ((await page.locator('.duplicate-group').count()) !== 0)
    throw new Error('Protected group filter did not apply');
  await page
    .getByRole('group', { name: '重复分组筛选' })
    .getByRole('button', { name: /全部/ })
    .click();
  await page
    .getByRole('button', { name: /日期待确认/ })
    .first()
    .click();
  await page
    .getByRole('button', { name: '选择 微信保存图片.jpg', exact: true })
    .click({ force: true });
  await page.getByRole('button', { name: '确认日期', exact: true }).click();
  await page.getByRole('textbox', { name: '批量拍摄日期' }).fill('2020-02-29');
  await page
    .getByRole('dialog', { name: '批量确认日期' })
    .getByRole('button', { name: '确认日期', exact: true })
    .click();
  await page.getByText('日期已更新，原文件保持不变', { exact: true }).waitFor();
  await page.getByRole('button', { name: /所有素材/ }).click();
  await page.setViewportSize({ width: 760, height: 800 });
  await page.screenshot({ path: '.local/screenshots/compact-window.png', fullPage: true });
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth))
    throw new Error('Window overflows horizontally');
  await page.setViewportSize({ width: 540, height: 760 });
  await page.screenshot({ path: '.local/screenshots/compact-window-small.png', fullPage: true });
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth))
    throw new Error('Small window overflows horizontally');
  await page.goto('http://127.0.0.1:5174/');
  await page.getByRole('heading', { name: '每一段时光，都值得好好收藏' }).waitFor();
  await page.screenshot({ path: '.local/screenshots/empty.png', fullPage: true });
  if (errors.length) throw new Error(errors.join('\n'));
  console.log(
    'UI checks passed: gallery, keyboard media selection, nested button keyboard actions, date sorting, inspector, viewer, keyboard navigation, search, duplicate selection/search/filters, date confirmation, compact windows, empty state.',
  );
} finally {
  await browser.close();
  await server.close();
}
