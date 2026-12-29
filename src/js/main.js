import '../css/site.styl';
import './index.js';
import { initCart } from './cart.js';
import { collections, loadCatalog, products, renderProductCard } from './catalog-data.js';

initCart();

const featured = document.querySelectorAll('#new-arrivals, #top-selling');
if (featured.length) {
  for (const section of featured) {
    section.querySelector('.products__list').setAttribute('aria-busy', 'true');
  }
  loadCatalog().then(() => {
    const bySku = new Map(products.map((product) => [product.sku, product]));
    for (const section of featured) {
      const list = section.querySelector('.products__list');
      const template = document.createElement('template');
      template.content.append(list.firstElementChild.cloneNode(true));
      const cards = (collections[section.id] ?? []).slice(0, 4)
        .map((sku) => bySku.get(sku)).filter(Boolean)
        .map((product) => renderProductCard(template, product));
      list.replaceChildren(...cards);
      list.removeAttribute('aria-busy');
    }
  }).catch(() => {
    for (const section of featured) {
      const list = section.querySelector('.products__list');
      const status = document.createElement('p');
      status.className = 'main-text';
      status.setAttribute('role', 'status');
      status.textContent = 'Could not load products.';
      list.replaceWith(status);
    }
  });
}

function whenNeeded(selector, initialize) {
  const elements = document.querySelectorAll(selector);
  if (!elements.length) return;
  const start = (element) => {
    Promise.resolve()
      .then(() => initialize(element))
      .catch((error) => {
        console.warn('Optional integration could not be loaded:', error);
      });
  };
  if (!('IntersectionObserver' in window)) {
    elements.forEach(start);
    return;
  }
  let remaining = elements.length;
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        observer.unobserve(entry.target);
        remaining -= 1;
        start(entry.target);
      });
      if (remaining === 0) observer.disconnect();
    },
    { rootMargin: '300px 0px' },
  );
  elements.forEach((element) => observer.observe(element));
}

whenNeeded('[data-reviews]', async (section) => {
  const { initReviews } = await import('./sliders.js');
  initReviews(section);
});
