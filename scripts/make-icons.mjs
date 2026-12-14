import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(import.meta.dirname, '..');
const outDir = path.join(root, 'public', 'icons');

const gradient = `
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#5b5bd6" />
      <stop offset="1" stop-color="#8b5cf6" />
    </linearGradient>
  </defs>`;

function mark({ size = 512, radius = 116, checkScale = 1, checkWidth = 46, shadow = true }) {
  const c = 256;
  const s = checkScale;
  const points = [
    [148, 264],
    [222, 338],
    [372, 188],
  ]
    .map(([x, y]) => `${c + (x - c) * s} ${c + (y - c) * s}`)
    .join(' L ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
    ${gradient}
    <rect width="512" height="512" rx="${radius}" fill="url(#g)" />
    ${
      shadow
        ? '<rect x="8" y="8" width="496" height="496" rx="' +
          Math.max(radius - 8, 0) +
          '" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="4" />'
        : ''
    }
    <path d="M ${points}" fill="none" stroke="#ffffff" stroke-width="${checkWidth * s}"
      stroke-linecap="round" stroke-linejoin="round" />
  </svg>`;
}

const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  ${gradient}
  <rect width="512" height="512" rx="116" fill="url(#g)" />
  <path d="M148 264 L222 338 L372 188" fill="none" stroke="#ffffff" stroke-width="46"
    stroke-linecap="round" stroke-linejoin="round" />
</svg>`;

await mkdir(outDir, { recursive: true });

const jobs = [
  ['icon-192.png', 192, mark({ radius: 44, checkWidth: 46 })],
  ['icon-512.png', 512, mark({ radius: 116 })],
  ['icon-maskable-512.png', 512, mark({ radius: 0, checkScale: 0.76, shadow: false })],
  ['apple-touch-icon.png', 180, mark({ radius: 0, checkScale: 0.92, shadow: false })],
];

for (const [name, size, svg] of jobs) {
  const buffer = await sharp(Buffer.from(svg)).resize(size, size).png({ compressionLevel: 9 }).toBuffer();
  await writeFile(path.join(outDir, name), buffer);
  console.log(`${name.padEnd(24)} ${size}x${size}  ${buffer.length} bytes`);
}

await writeFile(path.join(root, 'public', 'favicon.svg'), favicon, 'utf8');
console.log('favicon.svg              vector');
