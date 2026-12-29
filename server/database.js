import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { openPostgres } from './postgres.js';

const localPath = fileURLToPath(new URL('../.shop-co-data/', import.meta.url));
const productSeed = new URL('../src/js/products.json', import.meta.url);
const migration = new URL('./001-catalog.sql', import.meta.url);

const collections = {
  'new-arrivals': ['CS-010', 'CS-004', 'CS-005', 'CS-006'],
  'top-selling': ['CS-007', 'CS-008', 'CS-009', 'CS-011'],
};

export async function openDatabase({ connectionString, dataDir = localPath } = {}) {
  if (!connectionString) {
    const database = await PGlite.create(dataDir);
    return {
      query: database.query.bind(database),
      transaction: database.transaction.bind(database),
      close: database.close.bind(database),
    };
  }

  return openPostgres(connectionString);
}

export async function migrate(database, { seed } = {}) {
  await database.transaction(async (transaction) => {
    await transaction.query('SELECT pg_advisory_xact_lock(412910)');
    await transaction.query('CREATE TABLE IF NOT EXISTS shop_co_migrations (version integer PRIMARY KEY)');
    const { rows } = await transaction.query('SELECT version FROM shop_co_migrations');
    const versions = new Set(rows.map(({ version }) => version));

    if (!versions.has(1)) {
      await transaction.exec(await readFile(migration, 'utf8'));
      await transaction.query('INSERT INTO shop_co_migrations (version) VALUES (1)');
    }

    if (seed && !versions.has(2)) {
      const products = JSON.parse(await readFile(productSeed, 'utf8'));
      for (const [position, product] of products.entries()) {
        await transaction.query(
          'INSERT INTO products (sku, name, section, type, description, price, old_price, image, position) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
          [product.sku, product.name, product.section, product.type, product.description, product.price, product.oldPrice ?? null, JSON.stringify(product.image), position],
        );
        for (const [variantPosition, variant] of product.variants.entries()) {
          await transaction.query(
            'INSERT INTO variants (sku, product_sku, color, size, stock, position) VALUES ($1, $2, $3, $4, $5, $6)',
            [variant.sku, product.sku, variant.color, variant.size, variant.stock, variantPosition],
          );
        }
      }
      for (const [collection, skus] of Object.entries(collections)) {
        for (const [position, sku] of skus.entries()) {
          await transaction.query(
            'INSERT INTO collection_products (collection, product_sku, position) VALUES ($1, $2, $3)',
            [collection, sku, position],
          );
        }
      }
      await transaction.query('INSERT INTO shop_co_migrations (version) VALUES (2)');
    }
    if (!versions.has(3)) {
      await transaction.exec(await readFile(new URL('./003-orders.sql', import.meta.url), 'utf8'));
      await transaction.query('INSERT INTO shop_co_migrations (version) VALUES (3)');
    }
    if (!versions.has(4)) {
      await transaction.exec(await readFile(new URL('./004-admin.sql', import.meta.url), 'utf8'));
      await transaction.query('INSERT INTO shop_co_migrations (version) VALUES (4)');
    }
    if (!versions.has(5)) {
      await transaction.exec(await readFile(new URL('./005-contact.sql', import.meta.url), 'utf8'));
      await transaction.query('INSERT INTO shop_co_migrations (version) VALUES (5)');
    }
    if (!versions.has(6)) {
      await transaction.exec(await readFile(new URL('./006-product-management.sql', import.meta.url), 'utf8'));
      await transaction.query('INSERT INTO shop_co_migrations (version) VALUES (6)');
    }
    if (!versions.has(7)) {
      await transaction.exec(await readFile(new URL('./007-newsletter.sql', import.meta.url), 'utf8'));
      await transaction.query('INSERT INTO shop_co_migrations (version) VALUES (7)');
    }
    const { rows: galleryProducts } = await transaction.query("SELECT sku, image FROM products WHERE galleries = '{}'::jsonb");
    if (galleryProducts.length) {
      const photos = JSON.parse(await readFile(new URL('../src/js/product-photos.json', import.meta.url), 'utf8'));
      const colorPhotos = JSON.parse(await readFile(new URL('../src/js/product-color-photos.json', import.meta.url), 'utf8'));
      for (const product of galleryProducts) {
        const { rows: variants } = await transaction.query(
          'SELECT color FROM variants WHERE product_sku = $1 ORDER BY position', [product.sku],
        );
        const colors = [...new Set(variants.map(({ color }) => color))];
        const galleries = {};
        for (const color of colors) {
          const alternate = colorPhotos[product.sku]?.[color];
          if (alternate?.photos?.length) {
            galleries[color] = alternate;
            continue;
          }
          const front = { ...product.image, label: 'Front view' };
          const entry = photos[product.sku];
          galleries[color] = { photos: [front] };
          if (color === colors[0] && entry?.front === product.image.file) {
            galleries[color].photos.push(...entry.photos.map((photo) => ({
              ...photo, alt: `${front.alt} — ${photo.label.toLowerCase()}`,
            })));
          }
        }
        await transaction.query('UPDATE products SET galleries = $1 WHERE sku = $2', [JSON.stringify(galleries), product.sku]);
      }
    }
  });
}
