import sharp from 'sharp';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const directory = path.resolve('.local/fixtures');
await mkdir(path.join(directory, '手机导出'), { recursive: true });
await mkdir(path.join(directory, '聊天保存'), { recursive: true });
await mkdir(path.join(directory, '归档结果'), { recursive: true });
for (let index = 1; index <= 10; index++) {
  const input = path.resolve(`public/demo/${String(index).padStart(2, '0')}.jpg`);
  const target = path.join(directory, '手机导出', `IMG_${String(index).padStart(4, '0')}.jpg`);
  await sharp(input)
    .resize({ width: 1400 })
    .withExif({
      IFD0: { Make: 'Sample', Model: 'Media Vault Demo' },
      IFD2: {
        DateTimeOriginal: `2024:${index <= 6 ? '06' : '05'}:${String(index + 10).padStart(2, '0')} 14:30:00`,
      },
    })
    .jpeg({ quality: 85 })
    .toFile(target);
}
await copyFile(
  path.join(directory, '手机导出/IMG_0002.jpg'),
  path.join(directory, '聊天保存/旅行照片_副本.jpg'),
);
await copyFile(
  path.join(directory, '手机导出/IMG_0003.jpg'),
  path.join(directory, '聊天保存/IMG_0001.jpg'),
);
await sharp(path.resolve('public/demo/11.jpg'))
  .resize(600)
  .jpeg()
  .toFile(path.join(directory, '聊天保存/微信保存图片.jpg'));
await writeFile(
  path.join(directory, '手机导出/IMG_0004.xmp'),
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"></x:xmpmeta>',
);
await writeFile(
  path.join(directory, '聊天保存/说明.txt'),
  '此目录为生成的测试素材，不是用户照片。',
);
console.log(`Created local test media: ${directory}`);
