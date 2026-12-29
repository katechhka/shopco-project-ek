import { readFile, writeFile, mkdir } from 'node:fs/promises';

const directory = new URL('../netlify/database/migrations/', import.meta.url);
const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const json = async (path) => JSON.parse(await read(path));
const sql = (value) => value === null ? 'NULL' : typeof value === 'number' ? String(value)
  : "'" + String(value).replaceAll("'", "''") + "'";
const jsonSql = (value) => sql(JSON.stringify(value)) + '::jsonb';

await mkdir(directory, { recursive: true });
async function migration(name, contents) {
  const url = new URL(name, directory);
  try {
    const previous = await readFile(url, 'utf8');
    if (previous !== contents) throw new Error(`Existing migration ${name} must not be overwritten.`);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    await writeFile(url, contents, 'utf8');
  }
}

for (const [name, source] of [
  ['0001_catalog.sql', '001-catalog.sql'],
  ['0002_orders.sql', '003-orders.sql'],
  ['0003_admin.sql', '004-admin.sql'],
  ['0004_contact.sql', '005-contact.sql'],
  ['0005_product_management.sql', '006-product-management.sql'],
  ['0006_newsletter.sql', '007-newsletter.sql'],
]) {
  await migration(name, await read(`server/${source}`));
}

const products = await json('src/js/products.json');
const photos = await json('src/js/product-photos.json');
const colorPhotos = await json('src/js/product-color-photos.json');
const statements = ['-- Public demonstration inventory only. No local customer or administrator data.'];

for (const [position, product] of products.entries()) {
  const galleries = {};
  const colors = [...new Set(product.variants.map(({ color }) => color))];
  for (const color of colors) {
    if (colorPhotos[product.sku]?.[color]?.photos?.length) {
      galleries[color] = colorPhotos[product.sku][color];
      continue;
    }
    const front = { ...product.image, label: 'Front view' };
    const additional = photos[product.sku];
    galleries[color] = { photos: [front] };
    if (color === colors[0] && additional?.front === product.image.file) {
      galleries[color].photos.push(...additional.photos.map((photo) => ({
        ...photo, alt: `${front.alt} - ${photo.label.toLowerCase()}`,
      })));
    }
  }
  const values = [product.sku, product.name, product.section, product.type, product.description,
    product.price, product.oldPrice ?? null].map(sql);
  values.push(jsonSql(product.image), jsonSql(galleries), String(position));
  statements.push(`INSERT INTO products (sku, name, section, type, description, price, old_price, image, galleries, position) VALUES (${values.join(', ')});`);
  for (const [index, variant] of product.variants.entries()) {
    statements.push(`INSERT INTO variants (sku, product_sku, color, size, stock, position) VALUES (${[variant.sku, product.sku, variant.color, variant.size, variant.stock, index].map(sql).join(', ')});`);
  }
}

const collections = {
  'new-arrivals': ['CS-010', 'CS-004', 'CS-005', 'CS-006'],
  'top-selling': ['CS-007', 'CS-008', 'CS-009', 'CS-011'],
};
for (const [collection, skus] of Object.entries(collections)) {
  for (const [position, sku] of skus.entries()) {
    statements.push(`INSERT INTO collection_products (collection, product_sku, position) VALUES (${[collection, sku, position].map(sql).join(', ')});`);
  }
}
await migration('0007_demo_inventory.sql', statements.join('\n') + '\n');
