import { app, BrowserWindow, dialog, ipcMain, protocol, shell } from 'electron';
import { Worker } from 'node:worker_threads';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import sharp from 'sharp';
import type {
  AppState,
  ArchiveOptions,
  ArchivePlan,
  Library,
  MediaFile,
  WorkerRequest,
} from '../shared/types';
import { readState, readTask, writeState, writeTask } from './core/storage';
import { parseWallDate } from './core/dates';
import { errorMessage } from './core/files';
import { reconcileLibrary, refreshRecommendations } from './core/reconcile';
import { Semaphore } from './core/semaphore';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);
let window: BrowserWindow;
let state: AppState;
let dataDir: string;
let worker: Worker | null = null;
const selectedRoots = new Set<string>();
const files = new Map<string, MediaFile>();
const thumbnails = new Map<string, Promise<Buffer>>();
const thumbnailQueue = new Semaphore(3);
const runFile = promisify(execFile);

function refreshFiles() {
  files.clear();
  for (const library of state.libraries) for (const file of library.files) files.set(file.id, file);
}
function idle() {
  if (worker) throw new Error('请等待当前任务完成或先取消');
}
function library(id: string) {
  const found = state.libraries.find((item) => item.id === id);
  if (!found) throw new Error('媒体库不存在');
  return found;
}
function getFile(id: string) {
  const found = files.get(id);
  if (!found) throw new Error('文件不存在');
  return found;
}
function invalidatePlans(id: string) {
  state.tasks = state.tasks.filter((task) => task.libraryId !== id || task.status !== 'ready');
}
async function save() {
  await writeState(dataDir, state);
  refreshFiles();
}

function job<T>(input: Omit<WorkerRequest, 'dataDir'>): Promise<T> {
  idle();
  return new Promise((resolve, reject) => {
    const active = new Worker(path.join(__dirname, 'worker.cjs'), {
      workerData: { ...input, dataDir },
    });
    worker = active;
    let settled = false;
    const finish = () => {
      if (worker === active) worker = null;
      settled = true;
    };
    active.on('message', (message) => {
      if (message.progress) window?.webContents.send('vault:progress', message.progress);
      else if ('result' in message) {
        finish();
        resolve(message.result);
      } else if (message.error) {
        finish();
        reject(new Error(message.error));
      }
    });
    active.on('error', (error) => {
      finish();
      reject(error);
    });
    active.on('exit', (code) => {
      if (!settled) {
        finish();
        reject(new Error(`后台任务退出 (${code})，可从任务中心重试`));
      }
    });
  });
}

async function thumbnail(file: MediaFile): Promise<Buffer> {
  const key = `${file.hash}-v1`;
  const cache = path.join(dataDir, 'thumbnails', `${key}.webp`);
  try {
    return await readFile(cache);
  } catch {
    /* generate */
  }
  if (thumbnails.has(key)) return thumbnails.get(key)!;
  const promise = thumbnailQueue
    .run(async () => {
      await mkdir(path.dirname(cache), { recursive: true });
      let input: string | Buffer = file.path;
      if (file.kind === 'video') {
        const { stdout } = await runFile(
          'ffmpeg',
          [
            '-v',
            'error',
            '-ss',
            '0',
            '-i',
            file.path,
            '-frames:v',
            '1',
            '-vf',
            'scale=600:-2',
            '-f',
            'image2pipe',
            '-vcodec',
            'mjpeg',
            'pipe:1',
          ],
          { encoding: 'buffer', timeout: 15000, maxBuffer: 6 * 1024 * 1024, windowsHide: true },
        );
        input = stdout;
      }
      const result = await sharp(input, { limitInputPixels: 120_000_000 })
        .rotate()
        .resize(600, 600, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 78 })
        .toBuffer();
      await writeFile(cache, result);
      return result;
    })
    .finally(() => thumbnails.delete(key));
  thumbnails.set(key, promise);
  return promise;
}

async function mediaResponse(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const file = getFile(decodeURIComponent(url.pathname.slice(1)));
    if (file.kind === 'sidecar') return new Response(null, { status: 404 });
    if (url.hostname === 'thumbnail')
      return new Response(new Uint8Array(await thumbnail(file)), {
        headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=86400' },
      });
    if (url.hostname !== 'original') return new Response(null, { status: 404 });
    const info = await stat(file.path);
    const types: Record<string, string> = {
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      webp: 'image/webp',
      gif: 'image/gif',
      avif: 'image/avif',
      mp4: 'video/mp4',
      mov: 'video/quicktime',
      webm: 'video/webm',
      m4v: 'video/mp4',
    };
    const headers: Record<string, string> = {
      'Content-Type': types[file.extension] ?? 'application/octet-stream',
      'Accept-Ranges': 'bytes',
    };
    const range = request.headers.get('range');
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match || (!match[1] && !match[2])) return new Response(null, { status: 416 });
      const start = match[1] ? Number(match[1]) : Math.max(0, info.size - Number(match[2]));
      const end = match[1] && match[2] ? Math.min(Number(match[2]), info.size - 1) : info.size - 1;
      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start > end ||
        start >= info.size
      )
        return new Response(null, {
          status: 416,
          headers: { 'Content-Range': `bytes */${info.size}` },
        });
      headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`;
      headers['Content-Length'] = String(end - start + 1);
      return new Response(
        Readable.toWeb(createReadStream(file.path, { start, end })) as ReadableStream,
        { status: 206, headers },
      );
    }
    headers['Content-Length'] = String(info.size);
    return new Response(Readable.toWeb(createReadStream(file.path)) as ReadableStream, { headers });
  } catch {
    return new Response(null, { status: 404 });
  }
}

function registerIPC() {
  const handle = (channel: string, callback: (...args: any[]) => unknown) =>
    ipcMain.handle(channel, (event, ...args) => {
      if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame)
        throw new Error('请求来源无效');
      return callback(...args);
    });
  handle('vault:state', () => state);
  handle('vault:pick', async (multiple: boolean) => {
    const result = await dialog.showOpenDialog(window, {
      title: '选择媒体文件夹',
      properties: multiple
        ? ['openDirectory', 'multiSelections', 'createDirectory']
        : ['openDirectory', 'createDirectory'],
    });
    for (const root of result.filePaths) selectedRoots.add(root);
    return result.canceled ? [] : result.filePaths;
  });
  handle('vault:scan', async (options: { roots: string[] }) => {
    if (
      !Array.isArray(options?.roots) ||
      options.roots.length > 30 ||
      options.roots.some(
        (root) =>
          !selectedRoots.has(root) && !state.libraries.some((lib) => lib.roots.includes(root)),
      )
    )
      throw new Error('请先通过文件夹对话框选择来源目录');
    const result = await job<Library>({ type: 'scan', roots: options.roots });
    const previous = state.libraries.findIndex(
      (lib) => lib.roots.join('\0') === result.roots.join('\0'),
    );
    if (previous >= 0) {
      reconcileLibrary(result, state.libraries[previous]);
      invalidatePlans(result.id);
      state.libraries.splice(previous, 1);
    }
    state.libraries.unshift(result);
    await save();
    return result;
  });
  handle('vault:cancel', () => {
    worker?.postMessage('cancel');
  });
  handle('vault:date', async (id: string, ids: string[], date: string) => {
    idle();
    const lib = library(id);
    const value = parseWallDate(date);
    if (!value || !Array.isArray(ids)) throw new Error('日期格式不正确');
    const chosen = new Set(ids);
    const groupIds = new Set(
      lib.files.filter((file) => chosen.has(file.id) && file.groupId).map((file) => file.groupId),
    );
    for (const file of lib.files)
      if (chosen.has(file.id) || (file.groupId && groupIds.has(file.groupId)))
        file.date = {
          value,
          confidence: 'confirmed',
          source: '手动确认日期',
          precision: date.length === 10 ? 'day' : 'second',
        };
    refreshRecommendations(lib);
    invalidatePlans(id);
    await save();
    return lib;
  });
  handle('vault:keeper', async (id: string, groupId: string, keeperId: string) => {
    idle();
    const lib = library(id);
    const group = lib.duplicates.find((group) => group.id === groupId);
    if (!group || !group.fileIds.includes(keeperId) || group.protected)
      throw new Error('此分组不能更改保留项');
    group.keeperId = keeperId;
    group.reason = '用户手动选择保留项';
    invalidatePlans(id);
    await save();
    return lib;
  });
  handle('vault:plan', async (id: string, options: ArchiveOptions) => {
    if (!selectedRoots.has(options?.target)) throw new Error('请先选择归档目录');
    const plan = await job<ArchivePlan>({ type: 'plan', library: library(id), options });
    state.tasks.unshift(plan);
    await writeTask(dataDir, plan);
    await save();
    return plan;
  });
  handle('vault:execute', async (id: string) => {
    const plan = state.tasks.find((task) => task.id === id);
    if (!plan) throw new Error('任务不存在');
    // The journal may be newer than state after an interrupted run.
    const latest = (await readTask(dataDir, id)) ?? plan;
    try {
      const result = await job<ArchivePlan>({ type: 'archive', plan: latest });
      state.tasks = state.tasks.map((task) => (task.id === id ? result : task));
      await save();
      return result;
    } catch (error) {
      const journal = await readTask(dataDir, id);
      if (journal) {
        state.tasks = state.tasks.map((task) => (task.id === id ? journal : task));
        await save();
      }
      throw error;
    }
  });
  handle('vault:reveal', async (id: string) => {
    shell.showItemInFolder(getFile(id).path);
  });
  handle('vault:open-folder', async (folder: string) => {
    if (
      !state.tasks.some((task) => task.target === folder) &&
      !state.libraries.some((lib) => lib.roots.includes(folder))
    )
      throw new Error('目录尚未授权');
    const error = await shell.openPath(folder);
    if (error) throw new Error(error);
  });
  handle('vault:report', async (id: string) => {
    const plan = state.tasks.find((task) => task.id === id);
    if (!plan) throw new Error('任务不存在');
    const result = await dialog.showSaveDialog(window, {
      title: '导出整理报告',
      defaultPath: `拾光整理报告-${plan.id.slice(0, 8)}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) return false;
    await writeFile(result.filePath, JSON.stringify(plan, null, 2), 'utf8');
    return true;
  });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    window?.show();
    window?.focus();
  });
  app
    .whenReady()
    .then(async () => {
      dataDir = app.getPath('userData');
      state = await readState(dataDir);
      for (const lib of state.libraries) refreshRecommendations(lib);
      for (let i = 0; i < state.tasks.length; i++)
        state.tasks[i] = (await readTask(dataDir, state.tasks[i].id)) ?? state.tasks[i];
      refreshFiles();
      protocol.handle('media', mediaResponse);
      window = new BrowserWindow({
        width: 1440,
        height: 960,
        minWidth: 1080,
        minHeight: 720,
        backgroundColor: '#f6f7f4',
        title: '拾光 · 媒体库',
        autoHideMenuBar: true,
        icon: path.join(__dirname, '../resources/icon.png'),
        webPreferences: {
          preload: path.join(__dirname, 'preload.cjs'),
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
        },
      });
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      window.webContents.on('will-navigate', (event) => event.preventDefault());
      window.on('close', (event) => {
        if (worker) {
          event.preventDefault();
          dialog.showMessageBox(window, {
            type: 'info',
            message: '后台任务正在运行',
            detail: '请先在应用中取消任务，待安全停止后退出。',
          });
        }
      });
      registerIPC();
      const dev = process.env.VITE_DEV_SERVER_URL;
      if (dev) await window.loadURL(dev);
      else await window.loadFile(path.join(__dirname, '../dist/index.html'));
      app.on('activate', () => {
        window.show();
      });
    })
    .catch((error) => {
      dialog.showErrorBox('拾光启动失败', errorMessage(error));
      app.quit();
    });
  app.on('window-all-closed', () => app.quit());
}
