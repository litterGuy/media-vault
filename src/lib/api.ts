import type { AppState, Library, MediaFile, VaultAPI } from '../../shared/types';

declare global {
  interface Window {
    vault?: VaultAPI;
  }
}
export const isDesktop = Boolean(window.vault);
export const isDemo = !isDesktop && new URLSearchParams(location.search).get('demo') === '1';
const examples = [
  ['山野之间.jpg', '2024-06-18T16:32:00', '01'],
  ['海风来信.jpg', '2024-06-18T14:18:00', '02'],
  ['湖边的清晨.jpg', '2024-06-16T08:15:00', '03'],
  ['夏日出逃.jpg', '2024-06-15T12:40:00', '04'],
  ['森林漫步.jpg', '2024-06-12T10:22:00', '05'],
  ['向山而行.jpg', '2024-06-10T17:05:00', '06'],
  ['日落之前.jpg', '2024-05-28T18:45:00', '07'],
  ['远方的风景.jpg', '2024-05-25T11:30:00', '08'],
  ['一场旅行.jpg', '2024-05-20T15:20:00', '09'],
  ['山间小屋.jpg', '2024-05-18T09:10:00', '10'],
  ['海风来信_副本.jpg', '2024-06-18T14:18:00', '02'],
  ['微信保存图片.jpg', null, '11'],
] as const;
const demoFiles: MediaFile[] = examples.map(([name, date, image], index) => ({
  id: `demo-${index}`,
  name,
  path: `/示例相册/${name}`,
  root: '/示例相册',
  relativePath: name,
  extension: 'jpg',
  kind: 'image',
  size: 2457600 + Number(image) * 184379,
  mtimeMs: Date.parse(`${date ?? '2024-06-20T10:00:00'}Z`) + index * 1000,
  birthtimeMs: Date.parse(`${date ?? '2024-06-20T10:00:00'}Z`) + index * 1000,
  hash: `demo-image-${image}`,
  date: {
    value: date,
    confidence: date ? 'capture' : 'unknown',
    source: date ? 'EXIF 拍摄时间' : '未找到可靠日期',
    precision: 'second',
  },
  width: 4032,
  height: 3024,
  camera: index % 2 ? 'Apple iPhone 15 Pro' : 'SONY ILCE-7M4',
}));
const preview: AppState = {
  libraries: isDemo
    ? [
        {
          id: 'demo',
          name: '夏日旅行 · 示例媒体库',
          roots: ['/示例相册'],
          scannedAt: '2024-06-20T10:00:00',
          files: demoFiles,
          skipped: 3,
          issues: [],
          duplicates: [
            {
              id: 'demo-duplicates',
              fileIds: ['demo-1', 'demo-10'],
              keeperId: 'demo-1',
              reason: '拍摄时间相同，按来源路径稳定推荐',
              reclaimableBytes: demoFiles[10].size,
              protected: false,
            },
          ],
        },
      ]
    : [],
  tasks: [],
};
const desktopOnly = async (): Promise<never> => {
  throw new Error('请运行桌面版以选择真实文件夹。浏览器仅用于界面预览。');
};
function getLibrary(id: string): Library {
  return preview.libraries.find((lib) => lib.id === id)!;
}
const demoAPI: VaultAPI = {
  platform: 'preview',
  state: async () => structuredClone(preview),
  pickDirectories: desktopOnly,
  scan: desktopOnly,
  cancel: async () => undefined,
  setDate: async (id, ids, date) => {
    const lib = getLibrary(id);
    lib.files
      .filter((file) => ids.includes(file.id))
      .forEach((file) => {
        file.date = {
          value: `${date}T00:00:00`,
          source: '手动确认日期',
          confidence: 'confirmed',
          precision: 'day',
        };
      });
    return structuredClone(lib);
  },
  setKeeper: async (id, groupId, keeperId) => {
    const lib = getLibrary(id);
    const group = lib.duplicates.find((group) => group.id === groupId)!;
    group.keeperId = keeperId;
    group.reason = '用户手动选择保留项';
    return structuredClone(lib);
  },
  plan: desktopOnly,
  execute: desktopOnly,
  reveal: desktopOnly,
  openFolder: desktopOnly,
  exportReport: desktopOnly,
  onProgress: () => () => undefined,
  thumbnail: (id) => `./demo/${examples[Number(id.replace('demo-', ''))]?.[2] ?? '01'}.jpg`,
  original: (id) => `./demo/${examples[Number(id.replace('demo-', ''))]?.[2] ?? '01'}.jpg`,
};
export const api = window.vault ?? demoAPI;
