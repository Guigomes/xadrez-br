/**
 * Generates the PWA icons and favicon from the approved mascot artwork.
 * Run: npm run generate-icons
 */
import { readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import sharp from 'sharp';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sizes = [72, 96, 128, 144, 152, 192, 384, 512];
const maskableSizes = [192, 512];
const faviconSizes = [16, 32, 48];

function encodeIco(frames) {
  const directory = Buffer.alloc(6 + 16 * frames.length);
  directory.writeUInt16LE(1, 2); // icon, not cursor
  directory.writeUInt16LE(frames.length, 4);
  let offset = directory.length;
  for (const [index, { size, png }] of frames.entries()) {
    const entry = 6 + 16 * index;
    directory[entry] = size;
    directory[entry + 1] = size;
    directory.writeUInt16LE(1, entry + 4);
    directory.writeUInt16LE(32, entry + 6);
    directory.writeUInt32LE(png.length, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  }
  return Buffer.concat([directory, ...frames.map(({ png }) => png)]);
}

async function main() {
  const icons = join(__dirname, '../public/icons');
  const source = readFileSync(join(icons, 'icon-source.png'));
  const [r, g, b] = await sharp(source).extract({ left: 0, top: 0, width: 1, height: 1 })
    .toColourspace('srgb').removeAlpha().raw().toBuffer();
  for (const size of sizes) {
    await sharp(source).resize(size, size).png().toFile(join(icons, `icon-${size}x${size}.png`));
  }

  for (const size of maskableSizes) {
    // Leave room for the different home-screen masks, including a circle.
    const inner = Math.round(size * 0.64);
    const tile = await sharp(source).resize(inner, inner).png().toBuffer();
    await sharp({ create: { width: size, height: size, channels: 3, background: { r, g, b } } })
      .composite([{ input: tile, gravity: 'centre' }])
      .png().toFile(join(icons, `icon-maskable-${size}x${size}.png`));
  }

  const frames = await Promise.all(faviconSizes.map(async (size) => ({
    size,
    png: await sharp(source).resize(size, size).ensureAlpha().png().toBuffer(),
  })));
  writeFileSync(join(__dirname, '../public/favicon.ico'), encodeIco(frames));
  console.log('Ícones PWA, versões maskable e favicon gerados.');
}

main();
