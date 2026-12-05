import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';

await mkdir('resources', { recursive: true });
await sharp('public/favicon.svg').resize(512, 512).png().toFile('resources/icon.png');
const png = await sharp('public/favicon.svg').resize(256, 256).png().toBuffer();
const header = Buffer.alloc(22);
header.writeUInt16LE(1, 2); // ICO
header.writeUInt16LE(1, 4); // image count; 0 width/height denotes 256
header.writeUInt16LE(1, 10);
header.writeUInt16LE(32, 12);
header.writeUInt32LE(png.length, 14);
header.writeUInt32LE(22, 18);
await writeFile('resources/icon.ico', Buffer.concat([header, png]));
