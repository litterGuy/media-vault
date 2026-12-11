import { copyFile, cp, mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

const playwrightTemp = path.resolve('.local/playwright-tmp');
await mkdir(playwrightTemp, { recursive: true });
process.env.TEMP = playwrightTemp;
process.env.TMP = playwrightTemp;
process.env.TMPDIR = playwrightTemp;
const { _electron: electron, expect } = await import('@playwright/test');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const userData = path.resolve(`.local/desktop-test-${Date.now()}`);
await mkdir(userData, { recursive: true });
const executablePath = process.env.VAULT_EXECUTABLE;
const app = await electron.launch({
  executablePath,
  args: [...(executablePath ? [] : ['.']), `--user-data-dir=${userData}`, '--disable-gpu'],
  env,
  timeout: 30000,
});
const page = await app.firstWindow();
page.setDefaultTimeout(20000);
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
const fixtureRoot = path.resolve(`.local/desktop-fixtures-${Date.now()}`);
await cp(path.resolve('.local/fixtures/手机导出'), path.join(fixtureRoot, '手机导出'), {
  recursive: true,
});
await cp(path.resolve('.local/fixtures/聊天保存'), path.join(fixtureRoot, '聊天保存'), {
  recursive: true,
});
const source = path.join(fixtureRoot, '手机导出');
const source2 = path.join(fixtureRoot, '聊天保存');
const target = path.resolve(`.local/desktop-output-${Date.now()}`);
await mkdir(target, { recursive: true });
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const before = hash(await readFile(path.join(source, 'IMG_0001.jpg')));
try {
  const appData = await app.evaluate(({ app }) => app.getPath('userData'));
  if (path.resolve(appData) !== userData)
    throw new Error(`Test userData is not isolated: ${appData}`);
  await app.evaluate(
    ({ dialog }, sources) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: sources });
    },
    [source, source2],
  );
  await page
    .getByRole('button', { name: /打开文件夹/ })
    .first()
    .click();
  await page
    .getByRole('button', { name: '查看 IMG_0001.jpg', exact: true })
    .first()
    .waitFor({ timeout: 60000 });
  const scanned = await page.evaluate(() => window.vault.state());
  if (scanned.libraries[0].files.length !== 14)
    throw new Error(`Unexpected discovered files: ${scanned.libraries[0].files.length}`);
  const valid = scanned.libraries[0].files.find(
    (file) => file.name === 'IMG_0001.jpg' && file.root.endsWith('手机导出'),
  );
  if (valid.date.value !== '2024-06-11T14:30:00')
    throw new Error(`EXIF date missing: ${JSON.stringify(valid.date)}`);
  await page.waitForFunction(() => [...document.images].every((image) => image.complete));
  const loaded = await page.evaluate(
    () => [...document.images].filter((image) => image.naturalWidth > 0).length,
  );
  if (loaded < 10) throw new Error(`Thumbnail protocol failed: ${loaded} images loaded`);
  await mkdir('.local/screenshots', { recursive: true });
  await page.screenshot({ path: '.local/screenshots/desktop-real-library.png', fullPage: true });
  await app.evaluate(({ dialog }, destination) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [destination] });
  }, target);
  await page.getByRole('button', { name: '整理媒体库' }).click();
  await page.getByRole('button', { name: /选择归档文件夹/ }).click();
  await page.getByRole('button', { name: '预览整理结果' }).click();
  await page.getByText('整理预览已准备好', { exact: true }).waitFor({ timeout: 30000 });
  await page.screenshot({ path: '.local/screenshots/archive-preview.png', fullPage: true });
  await page.getByRole('button', { name: '开始复制归档' }).click();
  await page.getByText('归档完成', { exact: true }).first().waitFor({ timeout: 60000 });
  const result = await page.evaluate(() => window.vault.state());
  const task = result.tasks[0];
  if (task.status !== 'completed' || task.items.length !== 12 || task.duplicateCount !== 2)
    throw new Error(`Unexpected archive: ${JSON.stringify(task)}`);
  if (task.deduplicated?.length !== 2) throw new Error('Skipped source mappings missing');
  for (const item of task.items)
    if (hash(await readFile(item.source)) !== hash(await readFile(item.destination)))
      throw new Error(`Copy mismatch ${item.source}`);
  if (before !== hash(await readFile(path.join(source, 'IMG_0001.jpg'))))
    throw new Error('Source was modified');
  await page.screenshot({ path: '.local/screenshots/archive-complete.png', fullPage: true });
  await page.getByText('查看重复副本去向 · 2 份', { exact: true }).click();
  if ((await page.locator('.task-deduplicated>div').count()) !== 2)
    throw new Error('Skipped source review is missing');

  // Reimport into a target whose standalone images were renamed by another program.
  for (const item of task.items.filter(
    (item) => item.source.endsWith('.jpg') && !item.source.endsWith('IMG_0004.jpg'),
  )) {
    await rename(
      item.destination,
      path.join(path.dirname(item.destination), `renamed-${path.basename(item.destination)}`),
    );
  }
  async function targetFiles(directory) {
    let count = 0;
    for (const entry of await readdir(directory, { withFileTypes: true }))
      count += entry.isDirectory() ? await targetFiles(path.join(directory, entry.name)) : 1;
    return count;
  }
  await page.getByRole('button', { name: '整理媒体库' }).click();
  await page.getByRole('button', { name: /选择归档文件夹/ }).click();
  await page.getByRole('button', { name: '预览整理结果' }).click();
  await page.getByText('整理预览已准备好', { exact: true }).waitFor();
  const repeated = (await page.evaluate(() => window.vault.state())).tasks[0];
  if (repeated.reuseCount !== 12 || repeated.bytesToCopy !== 0)
    throw new Error(`Renamed targets not reused: ${JSON.stringify(repeated)}`);
  await page.screenshot({ path: '.local/screenshots/archive-reuse.png', fullPage: true });
  await page.getByRole('button', { name: '开始复制归档' }).click();
  await expect
    .poll(
      async () =>
        (await page.evaluate(() => window.vault.state())).tasks.find(
          (task) => task.id === repeated.id,
        )?.status,
      { timeout: 60000 },
    )
    .toBe('completed');
  const reusedTask = (await page.evaluate(() => window.vault.state())).tasks[0];
  if (
    reusedTask.status !== 'completed' ||
    !reusedTask.items.every((item) => item.status === 'reused')
  )
    throw new Error('Repeat import did not exclusively reuse files');
  if ((await targetFiles(target)) !== 12)
    throw new Error('Repeat import created extra target files');

  // Add a distinct companion in the isolated source, then confirm protection in the actual UI.
  await copyFile(path.join(source, 'IMG_0004.jpg'), path.join(source2, '关联照片.jpg'));
  await writeFile(path.join(source2, '关联照片.xmp'), '<rating>different companion</rating>');
  const roots = [source, source2];
  await page.evaluate(async (roots) => {
    await window.vault.scan({ roots });
  }, roots);
  await page.reload();
  await page.getByRole('button', { name: /重复素材/ }).click();
  await page
    .getByRole('group', { name: '重复分组筛选' })
    .getByRole('button', { name: /关联保护/ })
    .click();
  await page.getByText('关联保护 · 全部保留', { exact: true }).waitFor();
  const protectedCard = page.locator('.duplicate-group');
  if (await protectedCard.getByRole('button', { name: '当前保留' }).count())
    throw new Error('Protected groups incorrectly claim a single keeper');
  if (
    (await protectedCard.getByRole('button', { name: '关联保护 · 保留', exact: true }).count()) !==
    2
  )
    throw new Error('Protected group member labels incorrect');
  await page.screenshot({ path: '.local/screenshots/duplicates-protected.png', fullPage: true });
  if (errors.length) throw new Error(errors.join('\n'));
  console.log(
    `Desktop checks passed: EXIF, ${loaded} thumbnails, 2 duplicates mapped, 12 verified output files, renamed target reimport with zero new copies, protected companion UI, sources unchanged.`,
  );
} finally {
  const killTimer = setTimeout(() => app.process().kill(), 5000);
  try {
    await app.close();
  } finally {
    clearTimeout(killTimer);
  }
}
