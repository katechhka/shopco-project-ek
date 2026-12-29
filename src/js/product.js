import {
  colors, productColors, productDescription, productGallery, products, productTitle, productUrl, renderPrice, renderProductCard, sections,
  sectionUrl, setProductImage, sizes, types,
} from './catalog-data.js';
import { cartKey, readCart } from './catalog-cart.js';
import productMarkup from '../templates/product.html?raw';

const specifications = {
  'CS-001': ['100% cotton', 'Regular', 'Machine wash cold inside out. Air dry.'],
  'CS-002': ['95% cotton, 5% elastane', 'Regular', 'Wash at 30°C with similar colors. Reshape while damp.'],
  'CS-003': ['100% cotton', 'Regular', 'Machine wash at 30°C. Air dry.'],
  'CS-004': ['98% cotton, 2% elastane', 'Skinny', 'Machine wash cold inside out. Air dry.'],
  'CS-005': ['100% cotton', 'Regular', 'Machine wash at 30°C and iron on medium heat.'],
  'CS-006': ['100% cotton', 'Regular', 'Wash at 30°C with similar colors. Air dry.'],
  'CS-007': ['55% cotton, 45% linen', 'Relaxed', 'Machine wash on a gentle cycle. Iron while slightly damp.'],
  'CS-008': ['100% cotton', 'Regular', 'Wash inside out at 30°C. Avoid ironing the print.'],
  'CS-009': ['100% cotton denim', 'Loose', 'Wash cold with similar colors. Air dry.'],
  'CS-010': ['Cotton', 'Regular', 'Machine wash cold.'],
  'CS-011': ['Stretch denim', 'Skinny', 'Wash inside out.'],
  'FM-001': ['68% polyester, 29% viscose, 3% elastane', 'Tailored', 'Dry clean only. Store on a shaped hanger.'],
  'PT-001': ['100% polyester satin', 'Regular', 'Hand wash cold. Hang to dry and iron on low heat.'],
  'GY-001': ['92% polyester, 8% elastane', 'Athletic', 'Wash at 30°C. Skip fabric softener and air dry.'],
};

const measurements = {
  XS: ['82–88', '66–72', '84–90'],
  S: ['88–94', '72–78', '90–96'],
  M: ['94–100', '78–84', '96–102'],
  L: ['100–106', '84–90', '102–108'],
  XL: ['106–114', '90–98', '108–116'],
};

export function initProduct(root, sku, requestedColor, cart) {
  const product = products.find((item) => item.sku.toLowerCase() === sku.toLowerCase());
  if (product && product.section !== root.dataset.section) {
    location.replace(productUrl(product, requestedColor));
    return;
  }
  if (!product) {
    const heading = document.createElement('h1');
    heading.textContent = 'Product not found';
    const link = document.createElement('a');
    const section = sections[root.dataset.section];
    link.href = section ? sectionUrl(root.dataset.section) : new URL('./', location.href);
    link.textContent = section ? `Return to ${section}` : 'Return to the catalog';
    document.title = 'Product not found | SHOP.CO';
    root.replaceChildren(heading, link);
    return;
  }

  const options = productColors(product);
  const color = options.includes(requestedColor) ? requestedColor : product.variants.find(({ stock }) => stock > 0)?.color ?? options[0];
  const title = productTitle(product, color);
  const description = productDescription(product, color);
  const markup = new DOMParser().parseFromString(productMarkup, 'text/html');
  root.replaceChildren(markup.querySelector('template').content.cloneNode(true));
  root.classList.replace('catalog', 'product-detail');
  document.title = `${title} | SHOP.CO`;
  document.querySelector('meta[name="description"]').content = description;
  root.querySelector('h1').textContent = title;
  const section = root.querySelector('[data-product-section]');
  section.href = sectionUrl(product.section);
  section.textContent = sections[product.section];
  root.querySelector('[data-product-type]').textContent = types[product.type];
  root.querySelector('.product-detail__description').textContent = description;
  root.querySelector('[data-description]').textContent = description;
  renderPrice(root.querySelector('.product-detail__prices'), product);

  initGallery(root, productGallery(product, color));
  const variants = product.variants.filter((variant) => variant.color === color);
  initOptions(root, product, variants, color, cart);
  initTabs(root);
  initDetails(root, product, variants);
  initFaq(root);

  const relatedTemplate = root.querySelector('[data-related-card]');
  const related = products.filter((item) => item !== product);
  related.sort((a, b) => relevance(b, product) - relevance(a, product));
  root.querySelector('.product-detail__related .products__list')
    .append(...related.slice(0, 4).map((item) => renderProductCard(relatedTemplate, item)));
}

function relevance(candidate, product) {
  return Number(candidate.type === product.type) * 2 + Number(candidate.section === product.section);
}

function initGallery(root, photos) {
  const gallery = root.querySelector('.product-gallery');
  const main = gallery.querySelector('.product-gallery__main img');
  const thumbnails = gallery.querySelector('.product-gallery__thumbs');
  const template = gallery.querySelector('[data-photo-button]');
  function showPhoto(photo) {
    setProductImage(main, photo, '(min-width: 1280px) 444px, (min-width: 768px) 48vw, 92vw');
    main.parentElement.style.setProperty('--photo-background', photo.background ?? '');
  }
  showPhoto(photos[0]);
  if (photos.length < 2) return;

  gallery.classList.add('--has-thumbnails');
  const buttons = photos.map((photo, index) => {
    const button = template.content.firstElementChild.cloneNode(true);
    button.setAttribute('aria-label', photo.label);
    button.setAttribute('aria-pressed', String(index === 0));
    const thumbnail = button.querySelector('img');
    setProductImage(thumbnail, photo, '(min-width: 1280px) 150px, 30vw');
    thumbnail.alt = '';
    button.style.setProperty('--photo-background', photo.background ?? '');
    button.addEventListener('click', () => {
      showPhoto(photo);
      buttons.forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
    });
    return button;
  });
  thumbnails.replaceChildren(...buttons);
  thumbnails.hidden = false;
}

function initOptions(root, product, variants, color, cart) {
  const form = root.querySelector('.product-options');
  const productSizes = Object.keys(sizes)
    .filter((size) => variants.some((variant) => variant.size === size));
  const available = variants.filter((variant) => variant.stock > 0);
  let size = (available.find((variant) => variant.size === 'M') ?? available[0])?.size;
  let quantity = 1;

  const stock = form.querySelector('[data-stock]');
  const status = form.querySelector('[data-cart-status]');
  const decrease = form.querySelector('[data-decrease]');
  const increase = form.querySelector('[data-increase]');
  const output = form.querySelector('[data-quantity]');
  const add = form.querySelector('[data-add]');

  const colorLinks = productColors(product).map((value) => {
    const [label, shade] = colors[value];
    const link = document.createElement('a');
    link.className = 'product-options__color';
    link.href = productUrl(product, value);
    link.setAttribute('aria-label', label);
    link.title = label;
    link.style.setProperty('--swatch', shade);
    if (color === value) link.setAttribute('aria-current', 'page');
    return link;
  });

  const sizeButtons = productSizes.map((value) => {
    const button = createChoice('product-options__size', sizes[value]);
    button.textContent = sizes[value];
    button.addEventListener('click', () => {
      if (size === value) return;
      size = value;
      quantity = 1;
      updateOptions();
    });
    return [value, button];
  });

  form.querySelector('[data-colors]').append(...colorLinks);
  form.querySelector('[data-sizes]').append(...sizeButtons.map(([, button]) => button));

  function findVariant(value = size) {
    return variants.find((variant) => variant.size === value);
  }

  function updateQuantity() {
    const variant = findVariant();
    const inCart = variant ? readCart().get(variant.sku)?.quantity ?? 0 : 0;
    const limit = Math.max(0, (variant?.stock ?? 0) - inCart);
    quantity = limit ? Math.max(1, Math.min(quantity, limit)) : 0;
    output.value = quantity;
    decrease.disabled = quantity <= 1;
    increase.disabled = quantity >= limit;
    add.disabled = !limit;
    stock.textContent = !variant?.stock ? 'Out of stock in this color'
      : limit ? `${limit} available to add` : 'All available units are already in your cart';
    status.hidden = true;
  }

  function updateOptions() {
    for (const [value, button] of sizeButtons) {
      button.setAttribute('aria-pressed', String(value === size));
      button.disabled = !(findVariant(value)?.stock > 0);
    }
    updateQuantity();
  }

  decrease.addEventListener('click', () => {
    quantity -= 1;
    updateQuantity();
  });
  increase.addEventListener('click', () => {
    quantity += 1;
    updateQuantity();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const variant = findVariant();
    if (!variant?.stock || quantity < 1) return;
    const message = cart.add(variant, quantity);
    updateQuantity();
    status.textContent = message;
    status.hidden = false;
  });
  window.addEventListener('cart:change', updateQuantity);
  window.addEventListener('storage', (event) => {
    if (event.key === cartKey || event.key === null) updateQuantity();
  });
  updateOptions();
}

function createChoice(className, label) {
  const button = document.createElement('button');
  button.className = className;
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.title = label;
  return button;
}

function initTabs(root) {
  const tabs = [...root.querySelectorAll('[role="tab"]')];
  function select(active) {
    for (const tab of tabs) {
      const selected = tab === active;
      tab.tabIndex = selected ? 0 : -1;
      tab.setAttribute('aria-selected', String(selected));
      root.querySelector(`#${tab.getAttribute('aria-controls')}`).hidden = !selected;
    }
  }
  const keys = {
    ArrowLeft: (index) => (index + tabs.length - 1) % tabs.length,
    ArrowRight: (index) => (index + 1) % tabs.length,
    Home: () => 0,
    End: () => tabs.length - 1,
  };
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', (event) => {
      if (!Object.hasOwn(keys, event.key)) return;
      event.preventDefault();
      const next = tabs[keys[event.key](index)];
      select(next);
      next.focus();
    });
  });
}

function initDetails(root, product, variants) {
  const [material, fit, care] = specifications[product.sku] ?? [];
  for (const [field, value] of Object.entries({ material, fit, care })) {
    const element = root.querySelector(`[data-${field}]`);
    element.textContent = value ?? '';
    element.closest('li').hidden = !value;
  }
  root.querySelector('[data-faq-care]').textContent = care ?? 'See the care label on the garment.';
  const guide = root.querySelector('[data-size-guide]');
  for (const [size, values] of Object.entries(measurements)) {
    if (!variants.some((variant) => variant.size === size)) continue;
    const row = guide.insertRow();
    const heading = document.createElement('th');
    heading.scope = 'row';
    heading.textContent = size;
    row.append(heading);
    for (const value of values) row.insertCell().textContent = value;
  }
}

function initFaq(root) {
  for (const button of root.querySelectorAll('.product-faq__question')) {
    const answer = root.querySelector(`#${button.getAttribute('aria-controls')}`);
    button.addEventListener('click', () => {
      const open = button.getAttribute('aria-expanded') !== 'true';
      button.setAttribute('aria-expanded', String(open));
      answer.inert = !open;
    });
  }
}

