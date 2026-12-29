import { colors, loadCatalog, money, productGallery, productName, productUrl, setProductImage, sizes } from './catalog-data.js';
import { cartKey, hasCartItems, promoKey, readCart, readPromo, requestQuote, savePromo, setCartQuantity } from './catalog-cart.js';
import previewMarkup from '../templates/cart-preview.html?raw';

function observeCart(render) {
  window.addEventListener('cart:change', render);
  window.addEventListener('storage', (event) => {
    if (event.key === cartKey || event.key === promoKey || event.key === null) render();
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) render();
  });
}

function fillProduct(row, { product, variant }) {
  const link = row.querySelector('a');
  link.href = productUrl(product, variant.color);
  link.textContent = productName(product, variant.color);
  setProductImage(row.querySelector('img'), variant.image ?? productGallery(product, variant.color)[0]);
  row.querySelector('[data-size]').textContent = sizes[variant.size];
  row.querySelector('[data-color]').textContent = colors[variant.color][0];
}

function initCartPage(root) {
  const layout = root.querySelector('[data-cart-layout]');
  const empty = root.querySelector('[data-cart-empty]');
  const items = root.querySelector('.cart__items');
  const template = document.querySelector('#cart-item');
  const form = root.querySelector('.cart-summary__promo');
  const input = form.elements.promo;
  const promoStatus = root.querySelector('#cart-promo-status');
  const status = root.querySelector('[data-cart-status]');
  const quoteStatus = root.querySelector('[data-quote-status]');
  const amounts = root.querySelector('.cart-summary__amounts');
  const discountRow = root.querySelector('[data-discount-row]');
  const checkout = root.querySelector('.cart-summary__checkout');

  let promo = readPromo();
  let pendingQuote;
  input.value = promo;

  async function refreshQuote(cart, rows) {
    pendingQuote?.abort();
    quoteStatus.textContent = '';
    checkout.removeAttribute('href');
    checkout.setAttribute('aria-disabled', 'true');
    discountRow.hidden = true;
    if (!cart.size) {
      amounts.removeAttribute('aria-busy');
      return;
    }
    const controller = new AbortController();
    pendingQuote = controller;
    amounts.setAttribute('aria-busy', 'true');
    for (const element of amounts.querySelectorAll('strong')) element.textContent = '—';

    try {
      const summary = await requestQuote(cart, promo, controller.signal);
      if (controller.signal.aborted) return;
      const rowsBySku = new Map(rows.map((row) => [row.dataset.sku, row]));
      for (const { sku, lineTotal } of summary.items) {
        rowsBySku.get(sku).querySelector('[data-price]').textContent = money(lineTotal);
      }
      root.querySelector('[data-subtotal]').textContent = money(summary.subtotal);
      discountRow.hidden = !summary.discountPercent;
      discountRow.querySelector('span').textContent = `Discount (-${summary.discountPercent}%)`;
      root.querySelector('[data-discount]').textContent = `−${money(summary.discount)}`;
      root.querySelector('[data-delivery]').textContent = money(summary.delivery);
      root.querySelector('[data-total]').textContent = money(summary.total);
      checkout.href = checkout.dataset.checkoutUrl;
      checkout.removeAttribute('aria-disabled');
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error.code === 'STOCK_CHANGED') {
        const availability = new Map(error.issues.map((item) => [item.sku, item.available]));
        for (const row of rows) {
          if (!availability.has(row.dataset.sku)) continue;
          row.querySelector('[data-action="increase"]').disabled = true;
          const note = row.querySelector('[data-stock-note]');
          const available = availability.get(row.dataset.sku);
          note.textContent = available ? `Only ${available} available.` : 'Out of stock.';
        }
      }
      quoteStatus.textContent = error.code === 'STOCK_CHANGED'
        ? 'Availability has changed. Update quantities to see the order total.'
        : 'Could not check the order total. Refresh to try again.';
    } finally {
      if (!controller.signal.aborted) amounts.removeAttribute('aria-busy');
    }
  }

  function render() {
    const cart = readCart();
    const active = document.activeElement;
    const focusedSku = active.closest('[data-sku]')?.dataset.sku;
    const focusedAction = active.dataset.action;
    promo = readPromo();

    const rows = [...cart].map(([sku, item]) => {
      const row = template.content.firstElementChild.cloneNode(true);
      row.dataset.sku = sku;
      fillProduct(row, item);
      row.querySelector('[data-price]').textContent = money(item.product.price * item.quantity);
      row.querySelector('[data-quantity]').textContent = item.quantity;
      const label = `${item.product.name}, ${sizes[item.variant.size]}, ${colors[item.variant.color][0]}`;
      row.querySelector('.cart-item__quantity').setAttribute('aria-label', `Quantity for ${label}`);
      const remove = row.querySelector('[data-action="remove"]');
      const decrease = row.querySelector('[data-action="decrease"]');
      const increase = row.querySelector('[data-action="increase"]');
      remove.setAttribute('aria-label', `Remove ${label}`);
      decrease.setAttribute('aria-label', `Decrease quantity for ${label}`);
      increase.setAttribute('aria-label', `Increase quantity for ${label}`);
      decrease.disabled = item.quantity <= 1;
      increase.disabled = item.quantity >= item.variant.stock;
      return row;
    });

    items.replaceChildren(...rows);
    empty.hidden = cart.size > 0;
    layout.hidden = !cart.size;
    void refreshQuote(cart, rows);

    if (focusedSku) {
      const row = rows.find((element) => element.dataset.sku === focusedSku) ?? rows[0];
      const replacement = focusedAction && row?.querySelector(`[data-action="${focusedAction}"]:not(:disabled)`);
      (replacement || row?.querySelector('a') || empty.querySelector('a')).focus({ preventScroll: true });
    }
  }

  items.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const { sku } = button.closest('[data-sku]').dataset;
    const cart = readCart();
    const item = cart.get(sku);
    if (!item) return;
    const changes = { increase: 1, decrease: -1, remove: -item.quantity };

    try {
      setCartQuantity(cart, sku, item.quantity + changes[button.dataset.action]);
      status.textContent = '';
    } catch {
      status.textContent = 'Could not update the cart. Check browser storage settings.';
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const code = input.value.trim().toUpperCase();
    const button = event.submitter ?? form.querySelector('button');
    button.disabled = true;
    input.readOnly = true;
    promoStatus.textContent = 'Checking promo code…';

    try {
      const summary = await requestQuote(readCart(), code);
      savePromo(code);
      input.value = code;
      promoStatus.textContent = summary.discountPercent
        ? `${code} applied. You saved ${summary.discountPercent}%.`
        : 'No promo code applied.';
    } catch (error) {
      if (error.code === 'INVALID_PROMO') {
        input.setAttribute('aria-invalid', 'true');
        promoStatus.textContent = 'Invalid promo code.';
      } else {
        promoStatus.textContent = 'Could not apply the promo code. Try again.';
      }
    } finally {
      button.disabled = false;
      input.readOnly = false;
    }
  });

  input.addEventListener('input', () => {
    input.removeAttribute('aria-invalid');
    promoStatus.textContent = '';
  });

  observeCart(() => {
    const currentPromo = readPromo();
    if (promo !== currentPromo) {
      input.value = currentPromo;
      input.removeAttribute('aria-invalid');
      promoStatus.textContent = '';
    }
    render();
  });
  render();
}

function initCartPreview(trigger) {
  const markup = new DOMParser().parseFromString(previewMarkup, 'text/html');
  const wrapper = markup.querySelector('#cart-preview-wrapper').content.firstElementChild.cloneNode(true);
  const template = markup.querySelector('#cart-preview-item');
  const panel = wrapper.querySelector('.cart-preview__panel');
  const list = wrapper.querySelector('.cart-preview__items');
  const empty = wrapper.querySelector('.cart-preview__empty');
  const viewCart = wrapper.querySelector('.btn');
  const desktop = window.matchMedia('(min-width: 768px) and (hover: hover) and (pointer: fine)');

  trigger.before(wrapper);
  wrapper.prepend(trigger);
  const badge = document.createElement('span');
  badge.className = 'cart-preview__badge';
  badge.hidden = true;
  badge.setAttribute('aria-hidden', 'true');
  trigger.append(badge);
  viewCart.href = trigger.href;

  async function updateBadge() {
    try {
      if (hasCartItems()) await loadCatalog();
      const quantity = [...readCart().values()].reduce((total, item) => total + item.quantity, 0);
      badge.textContent = quantity > 99 ? '99+' : String(quantity);
      badge.hidden = quantity === 0;
      trigger.setAttribute('aria-label', quantity
        ? `Shopping cart, ${badge.textContent} ${quantity === 1 ? 'item' : 'items'}`
        : 'Shopping cart');
    } catch {
      badge.hidden = true;
      trigger.setAttribute('aria-label', 'Shopping cart');
    }
  }

  async function render() {
    empty.hidden = false;
    empty.textContent = 'Loading cart…';
    try {
      if (hasCartItems()) await loadCatalog();
    } catch {
      empty.textContent = 'Could not load the cart. Open the cart page to try again.';
      list.hidden = true;
      return;
    }
    if (panel.hidden) return;
    const focused = document.activeElement.closest('[data-sku]')?.dataset.sku;
    const cart = readCart();
    const rows = [...cart].map(([sku, item]) => {
      const row = template.content.firstElementChild.cloneNode(true);
      row.dataset.sku = sku;
      fillProduct(row, item);
      row.querySelector('[data-price]').textContent = `${item.quantity} × ${money(item.product.price)}`;
      return row;
    });
    list.replaceChildren(...rows);
    list.hidden = !cart.size;
    empty.hidden = cart.size > 0;
    empty.textContent = 'Your cart is empty.';
    if (focused && !panel.hidden) {
      (rows.find((row) => row.dataset.sku === focused)?.querySelector('a') ?? viewCart).focus({ preventScroll: true });
    }
  }

  function setOpen(open) {
    panel.hidden = !open;
    if (open) void render();
    if (desktop.matches) trigger.setAttribute('aria-expanded', String(open));
  }

  function updateMode() {
    if (panel.contains(document.activeElement)) trigger.focus({ preventScroll: true });
    setOpen(false);
    if (desktop.matches) trigger.setAttribute('aria-controls', panel.id);
    else {
      trigger.removeAttribute('aria-controls');
      trigger.removeAttribute('aria-expanded');
    }
  }

  wrapper.addEventListener('pointerenter', (event) => {
    if (desktop.matches && event.pointerType === 'mouse') setOpen(true);
  });
  wrapper.addEventListener('pointerleave', () => {
    if (!panel.contains(document.activeElement)) setOpen(false);
  });
  trigger.addEventListener('focus', () => {
    if (desktop.matches && trigger.matches(':focus-visible')) setOpen(true);
  });
  wrapper.addEventListener('focusout', (event) => {
    if (!wrapper.contains(event.relatedTarget)) setOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || panel.hidden || document.querySelector('dialog[open]')) return;
    if (panel.contains(document.activeElement)) trigger.focus({ preventScroll: true });
    setOpen(false);
  });
  desktop.addEventListener('change', updateMode);
  observeCart(() => {
    if (!panel.hidden) render();
    void updateBadge();
  });
  updateMode();
  void updateBadge();
}

export function initCart() {
  const root = document.querySelector('[data-cart]');
  if (root && !root.dataset.initialized) {
    root.dataset.initialized = 'true';
    const status = root.querySelector('[data-cart-status]');
    status.textContent = 'Loading cart…';
    loadCatalog().then(() => {
      status.textContent = '';
      initCartPage(root);
    }).catch(() => {
      status.textContent = 'Could not load the cart. Refresh to try again.';
    });
  }

  const trigger = document.querySelector('.header [data-cart-link]');
  if (trigger && !trigger.closest('.cart-preview')) initCartPreview(trigger);
}
