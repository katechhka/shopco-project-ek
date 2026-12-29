import { collections, colors, loadCatalog, money, productCards, productName, products, renderProductCard, sections, sizes, types } from './catalog-data.js';
import cardMarkup from '../templates/catalog-card.html?raw';
import { cart } from './catalog-cart.js';

const catalog = document.querySelector('.catalog[data-section]');

if (catalog && !catalog.dataset.initialized) {
  catalog.dataset.initialized = 'true';
  const params = new URLSearchParams(location.search);
  const productSku = params.get('product');
  const status = catalog.querySelector('.catalog__count');
  const filters = catalog.querySelector('[data-filters-open]');
  const sort = catalog.querySelector('[data-price-sort]');
  filters.hidden = sort.hidden = true;
  status.setAttribute('role', 'status');
  status.textContent = 'Loading products…';

  loadCatalog().then(async () => {
    if (productSku === null) {
      filters.hidden = sort.hidden = false;
      initCatalog(catalog);
      return;
    }
    const { initProduct } = await import('./product.js');
    initProduct(catalog, productSku, params.get('color'), cart);
  }).catch(() => {
    status.textContent = 'Could not load products. Refresh to try again.';
  });
}

function getCollection(section) {
  const skus = collections[section];
  if (skus) return skus.map((sku) => products.find((product) => product.sku === sku)).filter(Boolean);
  if (section === 'all') return products;
  if (section === 'sale') return products.filter(({ price, oldPrice }) => oldPrice > price);
  return products.filter((product) => product.section === section);
}

function normalizeSearch(value) {
  return value.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function matchesSearch({ product, color, variants }, terms) {
  const fields = [productName(product, color), product.sku, types[product.type], sections[product.section], ...variants.map((variant) => colors[variant.color][0])];
  const text = normalizeSearch(fields.join(' '));
  return terms.every((term) => text.includes(term));
}

function initCatalog(root) {
  const grid = root.querySelector('.catalog__grid');
  const sectionProducts = getCollection(root.dataset.section).flatMap(productCards);
  const query = root.dataset.section === 'all' ? new URLSearchParams(location.search).get('q')?.trim() : '';
  const search = normalizeSearch(query ?? '');
  const terms = search ? search.split(' ') : [];
  const searchResults = terms.length
    ? sectionProducts.filter((card) => matchesSearch(card, terms))
    : sectionProducts;
  const markup = new DOMParser().parseFromString(cardMarkup, 'text/html');
  const cardTemplate = markup.querySelector('template');
  const heading = root.querySelector('.catalog__heading');
  const count = root.querySelector('.catalog__count');
  const empty = root.querySelector('.catalog__empty');
  if (query) {
    document.title = 'Search Results | SHOP.CO';
    heading.textContent = 'Search Results';
    const details = root.querySelector('[data-search-query]');
    details.hidden = false;
    details.textContent = `Results for “${query}”`;
    const inputs = document.querySelectorAll('input[name="q"]');
    inputs.forEach((input) => { input.value = query; });
    if (!searchResults.length) empty.textContent = 'No products found. Try a different search.';
  }
  const pagination = root.querySelector('.catalog__pagination');
  const pages = pagination.querySelector('.catalog__pages');
  const previous = pagination.querySelector('[data-previous]');
  const next = pagination.querySelector('[data-next]');
  const desktop = window.matchMedia('(min-width: 1280px)');
  const sidebar = root.querySelector('.catalog-filters__sidebar');
  const dialog = root.querySelector('.catalog-filters-dialog');
  const form = root.querySelector('.catalog-filters');
  const open = root.querySelector('[data-filters-open]');
  const close = form.querySelector('[data-filters-close]');
  const low = form.elements.minimum;
  const high = form.elements.maximum;
  const range = form.querySelector('.catalog-filters__range');
  const variants = searchResults.flatMap((card) => card.variants).filter(({ stock }) => stock > 0);
  addChoices(form, 'types', 'type', types, new Set(searchResults.map(({ product }) => product.type)));
  addChoices(form, 'colors', 'color', colors, new Set(variants.map((variant) => variant.color)));
  addChoices(form, 'sizes', 'size', sizes, new Set(variants.map((variant) => variant.size)));

  const prices = searchResults.map(({ product }) => product.price);
  const highest = Math.max(0, ...prices);
  const floor = Math.min(Number(low.min), Math.floor(Math.min(...prices, Number(low.min)) / 100) * 100);
  const limit = Math.max(Number(high.max), Math.ceil(highest / 100) * 100);
  high.min = low.min = low.defaultValue = floor;
  low.value = floor;
  low.max = high.max = high.defaultValue = limit;
  high.value = limit;

  let minimum = low.valueAsNumber;
  let maximum = high.valueAsNumber;
  let selected = new FormData(form);
  let page = 0;
  let sortDirection = '';

  function render() {
    const chosenTypes = selected.getAll('type');
    const chosenColors = selected.getAll('color');
    const chosenSizes = selected.getAll('size');
    const matching = searchResults.filter(({ product, variants }) =>
      product.price >= minimum && product.price <= maximum &&
      (!chosenTypes.length || chosenTypes.includes(product.type)) &&
      ((!chosenColors.length && !chosenSizes.length) || variants.some(({ stock, color, size }) =>
        stock > 0 &&
        (!chosenColors.length || chosenColors.includes(color)) &&
        (!chosenSizes.length || chosenSizes.includes(size))
      ))
    );
    if (sortDirection) {
      const direction = sortDirection === 'asc' ? 1 : -1;
      matching.sort((first, second) => (first.product.price - second.product.price) * direction);
    }

    const perPage = desktop.matches ? 9 : 6;
    const totalPages = Math.ceil(matching.length / perPage);
    page = Math.min(page, Math.max(0, totalPages - 1));
    const start = page * perPage;
    const visible = matching.slice(start, start + perPage);
    grid.replaceChildren(...visible.map(({ product, color }) => renderProductCard(cardTemplate, product, color)));
    count.textContent = matching.length
      ? `Showing ${start + 1}–${start + visible.length} of ${matching.length}`
      : '0 products';
    empty.hidden = matching.length > 0;

    pagination.hidden = totalPages < 2;
    previous.disabled = page === 0;
    next.disabled = page + 1 >= totalPages;
    pages.replaceChildren();
    if (totalPages > 1) {
      for (let index = 0; index < totalPages; index += 1) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = String(index + 1);
        button.setAttribute('aria-label', `Page ${index + 1}`);
        if (index === page) button.setAttribute('aria-current', 'page');
        button.addEventListener('click', () => goToPage(index));
        pages.append(button);
      }
    }
  }

  function updateRange() {
    const lowerLimit = Number(low.min);
    const span = Number(high.max) - lowerLimit;
    range.style.setProperty('--from', `${(low.valueAsNumber - lowerLimit) / span * 100}%`);
    range.style.setProperty('--to', `${(high.valueAsNumber - lowerLimit) / span * 100}%`);
    low.setAttribute('aria-valuetext', money(low.valueAsNumber));
    high.setAttribute('aria-valuetext', money(high.valueAsNumber));
    form.querySelector('[data-price-low]').textContent = low.getAttribute('aria-valuetext');
    form.querySelector('[data-price-high]').textContent = high.getAttribute('aria-valuetext');
  }

  function placeFilters() {
    const hadFocus = dialog.open || form.contains(document.activeElement);
    if (dialog.open) dialog.close();
    restoreFilters();
    if (desktop.matches) sidebar.append(form);
    else dialog.append(form);
    if (hadFocus) (desktop.matches ? low : open).focus({ preventScroll: true });
  }

  function goToPage(index) {
    page = index;
    render();
    heading.focus();
  }

  previous.addEventListener('click', () => goToPage(page - 1));
  next.addEventListener('click', () => goToPage(page + 1));
  initPriceSort(root.querySelector('[data-price-sort]'), (direction) => {
    sortDirection = direction;
    page = 0;
    render();
  });
  open.addEventListener('click', () => {
    dialog.showModal();
    dialog.scrollTop = 0;
  });
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  function restoreFilters() {
    low.value = minimum;
    high.value = maximum;
    for (const input of form.querySelectorAll('input[type="checkbox"]')) {
      input.checked = selected.getAll(input.name).includes(input.value);
    }
    updateRange();
  }
  dialog.addEventListener('close', () => {
    restoreFilters();
    if (!desktop.matches) open.focus({ preventScroll: true });
  });
  low.addEventListener('input', () => {
    low.valueAsNumber = Math.min(low.valueAsNumber, high.valueAsNumber - Number(low.step));
    updateRange();
  });
  high.addEventListener('input', () => {
    high.valueAsNumber = Math.max(high.valueAsNumber, low.valueAsNumber + Number(high.step));
    updateRange();
  });
  function applyFilters() {
    minimum = low.valueAsNumber;
    maximum = high.valueAsNumber;
    selected = new FormData(form);
    page = 0;
    render();
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    applyFilters();
    if (dialog.open) dialog.close();
  });
  form.addEventListener('reset', (event) => {
    event.preventDefault();
    low.value = floor;
    high.value = limit;
    for (const input of form.querySelectorAll('input[type="checkbox"]')) input.checked = false;
    updateRange();
    if (!dialog.open) applyFilters();
  });
  desktop.addEventListener('change', () => {
    placeFilters();
    page = 0;
    render();
  });
  placeFilters();
  render();
}

function addChoices(form, group, name, options, available) {
  const list = form.querySelector(`[data-filter-${group}]`);
  for (const [value, option] of Object.entries(options)) {
    if (!available.has(value)) continue;
    const item = document.createElement('li');
    const label = document.createElement('label');
    label.className = 'catalog-filters__choice';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.name = name;
    input.value = value;
    const text = document.createElement('span');
    if (name === 'color') {
      const [colorName, shade] = option;
      text.className = 'catalog-filters__swatch';
      text.style.setProperty('--swatch', shade);
      text.title = colorName;
      const accessible = document.createElement('span');
      accessible.className = 'visually-hidden';
      accessible.textContent = colorName;
      text.append(accessible);
    } else {
      text.textContent = name === 'size' ? value : option;
    }
    label.append(input, text);
    item.append(label);
    list.append(item);
  }
}

function initPriceSort(sort, onSelect) {
  const trigger = sort.querySelector('.catalog__sort-trigger');
  const value = sort.querySelector('[data-sort-value]');
  const menu = sort.querySelector('[role="menu"]');
  const options = [...menu.querySelectorAll('[data-direction]')];

  function openMenu(option) {
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    option.focus();
  }

  function closeMenu() {
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  }

  trigger.addEventListener('click', () => {
    if (!menu.hidden) return closeMenu();
    const selected = menu.querySelector('[aria-checked="true"]');
    openMenu(selected ?? options[0]);
  });
  trigger.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    openMenu(event.key === 'ArrowDown' ? options[0] : options.at(-1));
  });
  menu.addEventListener('keydown', (event) => {
    const index = options.indexOf(document.activeElement);
    let target;
    switch (event.key) {
      case 'Tab':
        if (event.shiftKey) {
          event.preventDefault();
          trigger.focus();
          closeMenu();
        }
        return;
      case 'Escape':
        event.stopPropagation();
        trigger.focus();
        closeMenu();
        return;
      case 'ArrowDown':
        target = options[(index + 1) % options.length];
        break;
      case 'ArrowUp':
        target = options[(index + options.length - 1) % options.length];
        break;
      case 'Home':
        target = options[0];
        break;
      case 'End':
        target = options.at(-1);
        break;
      default:
        return;
    }
    event.preventDefault();
    target.focus();
  });
  menu.addEventListener('click', (event) => {
    const selected = event.target.closest('[data-direction]');
    if (!selected) return;
    options.forEach((option) => option.setAttribute('aria-checked', String(option === selected)));
    value.textContent = selected.textContent;
    onSelect(selected.dataset.direction);
    trigger.focus();
    closeMenu();
  });
  sort.addEventListener('focusout', (event) => {
    if (!sort.contains(event.relatedTarget)) closeMenu();
  });
  document.addEventListener('click', (event) => {
    if (!sort.contains(event.target)) closeMenu();
  });
}
