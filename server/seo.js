import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { catalog } from './catalog.js';

const pages = new Set([
  '/', '/catalog/', '/catalog/casual/', '/catalog/formal/', '/catalog/party/', '/catalog/gym/',
  '/new-arrivals/', '/top-selling/', '/sale/', '/contact/', '/delivery/',
]);
const privatePages = new Set(['/cart/', '/checkout/', '/admin/']);
const colorNames = { wht: 'White', blk: 'Black', pnk: 'Dusty Rose', blu: 'Blue', red: 'Red', org: 'Orange', grn: 'Green', gry: 'Charcoal' };
const escape = (value) => String(value).replace(/[&<>"']/g, (character) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const decode = (value) => value.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) =>
  ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" })[entity]);

function origin(request) {
  const configured = process.env.SITE_ORIGIN;
  const url = new URL(configured || `${request.protocol}://${request.get('host')}`);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid site origin');
  return url.origin;
}

function colorsFor(product) {
  return [...new Set(product.variants.map((variant) => variant.color))];
}

function productPath(product, color) {
  const params = new URLSearchParams({ product: product.sku.toLowerCase() });
  if (colorsFor(product).length > 1 && color) params.set('color', color);
  return `/catalog/${product.section}/?${params}`;
}

function productTitle(product, color) {
  const name = product.galleries[color]?.name ?? product.name;
  return colorsFor(product).length > 1 ? `${name} - ${colorNames[color]}` : name;
}

function imagePath(photo) {
  if (photo.file.startsWith('uploads/')) return `/api/media/${photo.file.slice(8, -5)}`;
  return `/images/${photo.file}`;
}

function variantsFor(data, path) {
  const section = path.split('/').filter(Boolean).at(-1);
  const skus = data.collections[section];
  let products = data.products;
  if (skus) products = skus.map((sku) => products.find((product) => product.sku === sku)).filter(Boolean);
  else if (section === 'sale') products = products.filter((product) => product.oldPrice > product.price);
  else if (section !== 'catalog') products = products.filter((product) => product.section === section);
  return products.flatMap((product) => colorsFor(product).map((color) => ({ product, color })));
}

function updateHead(html, metadata) {
  const { title, description, canonical, image, schema, noindex } = metadata;
  html = html.replace(/<title>[^<]*<\/title>/, () => `<title>${escape(title)}</title>`);
  html = html.replace(/<meta name="description" content="[^"]*"\s*\/?>/, () => `<meta name="description" content="${escape(description)}">`);
  const tags = [];
  if (noindex && !/<meta name="robots"/.test(html)) tags.push('<meta name="robots" content="noindex, follow">');
  if (canonical) tags.push(`<link rel="canonical" href="${escape(canonical)}">`);
  tags.push(
    '<meta property="og:site_name" content="SHOP.CO">',
    `<meta property="og:title" content="${escape(title)}">`,
    `<meta property="og:description" content="${escape(description)}">`,
    `<meta property="og:type" content="${schema?.['@type'] === 'Product' ? 'product' : 'website'}">`,
  );
  if (canonical) tags.push(`<meta property="og:url" content="${escape(canonical)}">`);
  if (image) tags.push(`<meta property="og:image" content="${escape(image)}">`, '<meta name="twitter:card" content="summary_large_image">');
  if (schema) tags.push(`<script type="application/ld+json">${JSON.stringify(schema).replaceAll('<', '\\u003c')}</script>`);
  return html.replace('</head>', () => `${tags.join('\n    ')}\n  </head>`);
}

export function registerSeo(app, database, dist) {
  app.get('/robots.txt', (request, response) => {
    response.type('text/plain').send(`User-agent: *\nDisallow: /api/\nAllow: /api/media/\nSitemap: ${origin(request)}/sitemap.xml\n`);
  });
  app.get('/sitemap.xml', async (request, response) => {
    const base = origin(request);
    const data = await catalog(database);
    const paths = [...pages, ...data.products.flatMap((product) => colorsFor(product).map((color) => productPath(product, color)))];
    response.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...new Set(paths)].map((path) => `  <url><loc>${escape(base + path)}</loc></url>`).join('\n')}\n</urlset>`);
  });
  app.use(async (request, response, next) => {
    if (!['GET', 'HEAD'].includes(request.method)) return next();
    const path = request.path;
    if (!pages.has(path) && !privatePages.has(path)) return next();
    let html;
    try {
      html = await readFile(join(dist, path.slice(1), 'index.html'), 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return next();
      throw error;
    }
    const base = origin(request);
    const url = new URL(request.originalUrl, base);
    const metadata = {
      title: decode(html.match(/<title>([^<]*)<\/title>/)?.[1] ?? 'SHOP.CO'),
      description: decode(html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? 'SHOP.CO clothing store.'),
      canonical: base + path,
      image: base + '/images/optimized/home-image-13-960.webp',
      noindex: privatePages.has(path) || url.searchParams.has('q'),
    };
    let status = 200;
    if (path.startsWith('/catalog/') || ['/sale/', '/new-arrivals/', '/top-selling/'].includes(path)) {
      const data = await catalog(database);
      const sku = url.searchParams.get('product');
      if (sku) {
        const product = data.products.find((item) => item.sku.toLowerCase() === sku.toLowerCase());
        if (!product) {
          metadata.title = 'Product not found | SHOP.CO';
          metadata.description = 'This product is unavailable.';
          metadata.noindex = true;
          status = 404;
        } else {
          const options = colorsFor(product);
          const requested = url.searchParams.get('color');
          const color = options.includes(requested) ? requested : product.variants.find(({ stock }) => stock > 0)?.color ?? options[0];
          const canonicalPath = productPath(product, color);
          if (path !== `/catalog/${product.section}/`) return response.redirect(301, canonicalPath);
          const gallery = product.galleries[color];
          const photos = gallery?.photos ?? [product.image];
          const name = productTitle(product, color);
          const description = gallery?.description ?? product.description;
          Object.assign(metadata, { title: `${name} | SHOP.CO`, description, canonical: base + canonicalPath, image: base + imagePath(photos[0]) });
          metadata.schema = {
            '@context': 'https://schema.org', '@type': 'Product', name, description, sku: product.sku,
            image: photos.map((photo) => base + imagePath(photo)), color: colorNames[color],
            offers: {
              '@type': 'Offer', url: metadata.canonical, priceCurrency: 'RUB', price: product.price,
              availability: product.variants.some((variant) => variant.color === color && variant.stock > 0)
                ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
            },
          };
          html = html.replace('</main>', () => `<noscript><section><h2>${escape(name)}</h2><p>${escape(description)}</p><p>${product.price} ₽</p></section></noscript></main>`);
        }
      } else if (!metadata.noindex) {
        const entries = variantsFor(data, path);
        metadata.schema = {
          '@context': 'https://schema.org', '@type': 'ItemList',
          itemListElement: entries.map(({ product, color }, index) => ({
            '@type': 'ListItem', position: index + 1, url: base + productPath(product, color), name: productTitle(product, color),
          })),
        };
        html = html.replace('</main>', () => `<noscript><ul>${entries.map(({ product, color }) => `<li><a href="${escape(productPath(product, color))}">${escape(productTitle(product, color))}</a></li>`).join('')}</ul></noscript></main>`);
      }
    }
    if (metadata.noindex) response.set('X-Robots-Tag', 'noindex, follow');
    response.set('Cache-Control', 'no-cache');
    response.status(status).type('html').send(updateHead(html, metadata));
  });
}
