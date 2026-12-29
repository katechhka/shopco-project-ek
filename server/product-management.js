import { randomUUID } from 'node:crypto';
import sharp from 'sharp';

const colors = new Set(['wht', 'blk', 'pnk', 'blu', 'red', 'org', 'grn', 'gry']);
const sizes = new Set(['XS', 'S', 'M', 'L', 'XL']);
const skuPattern = /^[A-Z0-9-]{1,48}$/;
const imageLimit = 32;
const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const failure = (status, code) => ({ status, code });

function parseGroups(body) {
  if (!Array.isArray(body?.colors) || !body.colors.length || body.colors.length > colors.size ||
      !Array.isArray(body.expected) || body.expected.length > colors.size * sizes.size) return null;
  const seen = new Set();
  let total = 0;
  for (const group of body.colors) {
    if (!colors.has(group?.color) || seen.has(group.color) ||
      !Array.isArray(group.sizes) || !group.sizes.length || group.sizes.length > sizes.size ||
      !Array.isArray(group.photos) || !group.photos.length || group.photos.length > 6) return null;
    seen.add(group.color);
    total += group.photos.length;
    const usedSizes = new Set();
    const usedFiles = new Set();
    for (const item of group.sizes) {
      if (!sizes.has(item?.size) || usedSizes.has(item.size) || !integer(item.stock, 0, 1000000)) return null;
      usedSizes.add(item.size);
    }
    for (const photo of group.photos) {
      if (typeof photo?.file === 'string') {
        if (photo.data !== undefined || usedFiles.has(photo.file) || photo.file.length > 240) return null;
        usedFiles.add(photo.file);
      } else if (typeof photo?.data !== 'string' || photo.data.length > 2800000 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(photo.data)) return null;
    }
  }
  if (total > imageLimit) return null;
  const expected = new Map();
  for (const item of body.expected) {
    if (typeof item?.sku !== 'string' || !skuPattern.test(item.sku) || expected.has(item.sku) ||
      !integer(item.stock, 0, 2147483647)) return null;
    expected.set(item.sku, item.stock);
  }
  return { groups: body.colors, expected };
}

async function preparePhotos(groups) {
  const media = [];
  for (const group of groups) {
    group.photos = await Promise.all(group.photos.map(async (photo) => {
      if (photo.file) return { file: photo.file };
      const source = Buffer.from(photo.data, 'base64');
      if (source.length > 2100000) throw new Error('Image is too large');
      const image = sharp(source, { limitInputPixels: 25000000 });
      const meta = await image.metadata();
      if (!['jpeg', 'png', 'webp'].includes(meta.format) || (meta.pages ?? 1) > 1) throw new Error('Invalid image');
      const { data, info } = await image.rotate().resize({
        width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true,
      }).webp({ quality: 86 }).toBuffer({ resolveWithObject: true });
      const id = randomUUID();
      const item = { id, content: data, width: info.width, height: info.height };
      media.push(item);
      return { file: `uploads/${id}.webp`, width: item.width, height: item.height, uploaded: true };
    }));
  }
  return media;
}

export async function saveManagedProduct(database, sku, product, body) {
  const parsed = parseGroups(body);
  if (!parsed) return failure(400, 'INVALID_VARIANTS');
  const { groups, expected } = parsed;
  const creating = !sku;
  if (creating && (typeof body.createKey !== 'string' ||
    !/^[a-f0-9]{32}$/i.test(body.createKey))) return failure(400, 'INVALID_PRODUCT');
  let media;
  try {
    media = await preparePhotos(groups);
  } catch {
    return failure(400, 'INVALID_IMAGE');
  }
  const code = sku ?? `SC-P-${body.createKey.toUpperCase()}`;

  return database.transaction(async (transaction) => {
    let existing;
    let variants = [];
    if (creating) {
      if (expected.size) return failure(400, 'INVALID_VARIANTS');
      await transaction.query('SELECT pg_advisory_xact_lock(412911)');
      const { rows } = await transaction.query('SELECT sku FROM products WHERE sku = $1', [code]);
      if (rows.length) return failure(409, 'PRODUCT_EXISTS');
    } else {
      ({ rows: variants } = await transaction.query(
        'SELECT sku, color, size, stock, active FROM variants WHERE product_sku = $1 ORDER BY sku FOR UPDATE', [code],
      ));
      ({ rows: [existing] } = await transaction.query(
        'SELECT name, description, revision, galleries FROM products WHERE sku = $1 AND NOT archived FOR UPDATE', [code],
      ));
      if (!existing) return failure(404, 'PRODUCT_NOT_FOUND');
      if (existing.revision !== product.revision) return failure(409, 'PRODUCT_CHANGED');
      const active = variants.filter((variant) => variant.active);
      if (active.length !== expected.size || active.some((variant) => expected.get(variant.sku) !== variant.stock)) {
        return failure(409, 'STOCK_CHANGED');
      }
    }

    const galleries = {};
    for (const group of groups) {
      const previous = existing?.galleries?.[group.color] ?? {};
      const photos = [];
      for (const [index, photo] of group.photos.entries()) {
        const old = previous.photos?.find((item) => item.file === photo.file);
        if (!photo.uploaded && !old) return failure(400, 'INVALID_IMAGE');
        const label = index === 0 ? 'Front view'
          : ['Back view', 'On a model'].includes(old?.label) ? old.label : `Photo ${index + 1}`;
        if (photo.uploaded) {
          photos.push({
            file: photo.file, width: photo.width, height: photo.height, label,
            alt: `${product.name} — ${label}`, background: '#f0eeed',
          });
        } else {
          photos.push({ ...old, label });
        }
      }
      galleries[group.color] = { photos };
      if (previous.name && existing.name === product.name) galleries[group.color].name = previous.name;
      if (previous.description && existing.description === product.description) galleries[group.color].description = previous.description;
    }

    for (const item of media) {
      await transaction.query('INSERT INTO product_media (id, content, width, height) VALUES ($1, $2, $3, $4)',
        [item.id, item.content, item.width, item.height]);
    }
    const front = JSON.stringify(galleries[groups[0].color].photos[0]);
    const galleryData = JSON.stringify(galleries);
    const values = [product.name, product.description, product.section, product.type, product.price, product.oldPrice, front, galleryData, code];
    if (creating) {
      await transaction.query(`
        INSERT INTO products (name, description, section, type, price, old_price, image, galleries, sku, position)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,(SELECT COALESCE(max(position),-1)+1 FROM products))
      `, values);
      await transaction.query(`
        INSERT INTO collection_products (collection, product_sku, position)
        VALUES ('new-arrivals', $1, (SELECT COALESCE(min(position),1)-1 FROM collection_products WHERE collection = 'new-arrivals'))
      `, [code]);
    } else {
      await transaction.query(`
        UPDATE products SET name=$1, description=$2, section=$3, type=$4, price=$5, old_price=$6,
          image=$7, galleries=$8, revision=revision+1 WHERE sku=$9
      `, values);
      await transaction.query('UPDATE variants SET active = false WHERE product_sku = $1', [code]);
    }
    let position = 0;
    for (const group of groups) {
      for (const item of group.sizes) {
        const old = variants.find((variant) => variant.color === group.color && variant.size === item.size);
        const variantSku = old?.sku ?? `${code}-${group.color.toUpperCase()}-${item.size}`;
        await transaction.query(`
          INSERT INTO variants (sku, product_sku, color, size, stock, position, active)
          VALUES ($1,$2,$3,$4,$5,$6,true)
          ON CONFLICT (product_sku, color, size) DO UPDATE SET
            stock=EXCLUDED.stock, position=EXCLUDED.position, active=true
        `, [variantSku, code, group.color, item.size, item.stock, position++]);
      }
    }
    return { status: creating ? 201 : 200, sku: code };
  });
}
