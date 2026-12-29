import imageVariants from './image-variants.json';

export let products = [];
export let collections = {};

let pendingCatalog;
const variantsBySku = new Map();

export function loadCatalog() {
  pendingCatalog ??= fetch(siteUrl('api/catalog'))
    .then((response) => {
      if (!response.ok) throw new Error('Catalog unavailable');
      return response.json();
    })
    .then((data) => {
      products = data.products;
      collections = data.collections;
      variantsBySku.clear();
      for (const product of products) {
        for (const variant of product.variants) {
          variantsBySku.set(variant.sku, { product, variant });
        }
      }
    })
    .catch((error) => {
      pendingCatalog = undefined;
      throw error;
    });
  return pendingCatalog;
}

export function findVariant(sku) {
  return variantsBySku.get(sku);
}

export const sections = { casual: 'Casual', formal: 'Formal', party: 'Party', gym: 'Gym' };
export const types = {
  't-shirt': 'T-shirt', polo: 'Polo', jeans: 'Jeans', shirt: 'Shirt', shorts: 'Shorts', blazer: 'Blazer',
};
export const sizes = { XS: 'X-Small', S: 'Small', M: 'Medium', L: 'Large', XL: 'X-Large' };
export const colors = {
  wht: ['White', '#faf9f5'],
  blk: ['Black', '#222224'],
  pnk: ['Dusty Rose', '#a97079'],
  blu: ['Blue', '#315f9a'],
  red: ['Red', '#8b323c'],
  org: ['Orange', '#c85928'],
  grn: ['Green', '#4d5946'],
  gry: ['Charcoal', '#4b4a4c'],
};

const rubles = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 });

export function money(amount) {
  return rubles.format(amount);
}

export function sectionUrl(section) {
  return siteUrl(`catalog/${section}/`);
}

export function productUrl(product, color) {
  const url = sectionUrl(product.section);
  url.searchParams.set('product', product.sku.toLowerCase());
  if (color) url.searchParams.set('color', color);
  return url;
}

export function productColors(product) {
  return [...new Set(product.variants.map(({ color }) => color))];
}

export function productCards(product) {
  const options = productColors(product);
  if (options.length < 2) return [{ product, variants: product.variants }];
  return options.map((color) => ({
    product,
    color,
    variants: product.variants.filter((variant) => variant.color === color),
  }));
}

export function productName(product, color) {
  return product.galleries?.[color]?.name ?? product.name;
}

export function productTitle(product, color) {
  const name = productName(product, color);
  if (!color || productColors(product).length < 2) return name;
  return `${name} — ${colors[color][0]}`;
}

export function productDescription(product, color) {
  return product.galleries?.[color]?.description ?? product.description;
}

export function productGallery(product, color) {
  return product.galleries?.[color]?.photos ?? [{ ...product.image, label: 'Front view' }];
}

export function imageUrl(file) {
  if (file.startsWith('uploads/')) return siteUrl(`api/media/${file.slice('uploads/'.length, -'.webp'.length)}`);
  return siteUrl(`images/${file}`);
}

export function siteUrl(path) {
  const cartUrl = document.querySelector('.header [data-cart-link]').href;
  return new URL(`../${path}`, cartUrl);
}

export function setProductImage(element, image, sizesHint = '160px') {
  element.alt = image.alt;
  element.width = image.width;
  element.height = image.height;
  const variants = imageVariants[image.file];
  if (variants?.length) {
    element.sizes = sizesHint;
    element.srcset = variants.map(({ file, width }) => `${imageUrl(file)} ${width}w`).join(', ');
    element.src = imageUrl(variants[Math.min(1, variants.length - 1)].file);
  } else {
    element.removeAttribute('sizes');
    element.removeAttribute('srcset');
    element.src = imageUrl(image.file);
  }
}

export function renderPrice(element, product) {
  const price = document.createElement('span');
  price.textContent = money(product.price);
  element.replaceChildren(price);
  if (product.oldPrice) {
    const oldPrice = document.createElement('del');
    oldPrice.textContent = money(product.oldPrice);
    const discount = document.createElement('span');
    discount.className = 'product-card__discount';
    discount.textContent = `−${Math.round((1 - product.price / product.oldPrice) * 100)}%`;
    element.append(oldPrice, discount);
  }
}

export function renderProductCard(template, product, color) {
  const card = template.content.firstElementChild.cloneNode(true);
  const options = productColors(product);
  const selected = color ?? options[0];
  const [photo] = productGallery(product, selected);
  card.querySelector('a').href = productUrl(product, options.length > 1 ? selected : undefined);
  card.querySelector('h2, h3').textContent = productTitle(product, options.length < 2 ? selected : color);
  const image = card.querySelector('img');
  setProductImage(image, photo, '(min-width: 1280px) 295px, (min-width: 768px) 33vw, 50vw');
  if (photo.background) {
    card.classList.add('--contain-photo');
    image.parentElement.style.setProperty('--photo-background', photo.background);
  }
  renderPrice(card.querySelector('.product-card__prices'), product);
  return card;
}

