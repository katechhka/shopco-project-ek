import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import sharp from 'sharp';

const directory = 'public/images';
const destination = join(directory, 'optimized');
const products = JSON.parse(await readFile('src/js/products.json', 'utf8'));
const extras = JSON.parse(await readFile('src/js/product-photos.json', 'utf8'));
const colors = JSON.parse(await readFile('src/js/product-color-photos.json', 'utf8'));
const files = new Set(products.map(({ image }) => image.file));
for (const entry of Object.values(extras)) {
  for (const photo of entry.photos) files.add(photo.file);
}
for (const product of Object.values(colors)) {
  for (const entry of Object.values(product)) {
    for (const photo of entry.photos) files.add(photo.file);
  }
}
files.add('home-image-13.jpeg');
await mkdir(destination, { recursive: true });
const manifest = {};
for (const file of files) {
  const source = join(directory, file);
  const { width } = await sharp(source).metadata();
  const hero = file === 'home-image-13.jpeg';
  const widths = hero ? [480, 960, 1440] : [320, 640, 960];
  const candidates = [...new Set(widths.map((size) => Math.min(size, width)))];
  const name = basename(file, extname(file));
  manifest[file] = [];
  for (const candidate of candidates) {
    const output = `optimized/${name}-${candidate}.webp`;
    const { size } = await sharp(source).resize({ width: candidate, withoutEnlargement: true })
      .webp({ quality: hero ? 86 : 84 }).toFile(join(directory, output));
    manifest[file].push({ file: output, width: candidate, bytes: size });
  }
}
await writeFile('src/js/image-variants.json', JSON.stringify(manifest, null, 2) + '\n');
console.log(`Optimized ${files.size} source images.`);
