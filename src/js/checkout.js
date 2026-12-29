import { colors, findVariant, loadCatalog, money, productGallery, productName, setProductImage, siteUrl, sizes } from './catalog-data.js';
import { cartKey, completeCart, promoKey, readCart, readPromo, requestQuote } from './catalog-cart.js';

const attemptKey = 'shop-co:checkout-attempt:v1';
const errors = {
  name: 'Enter your full name.',
  email: 'Enter a valid email address.',
  phone: 'Enter a phone number with 7 to 15 digits.',
  city: 'Enter your city.',
  address: 'Enter your street address.',
  postalCode: 'Enter a valid postal code.',
};

function readAttempt() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(attemptKey));
    return saved?.key && Array.isArray(saved.items) ? saved : null;
  } catch {
    return null;
  }
}

function saveAttempt(attempt) {
  try {
    if (attempt) sessionStorage.setItem(attemptKey, JSON.stringify(attempt));
    else sessionStorage.removeItem(attemptKey);
  } catch {
    // The in-memory key still covers retries in the active page.
  }
}

function createKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

async function fingerprint(payload) {
  if (!crypto.subtle) return null;
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function initCheckout(root) {
  const form = root.querySelector('[data-checkout-form]');
  const heading = root.querySelector('[data-checkout-heading]');
  const status = root.querySelector('[data-checkout-status]');
  const empty = root.querySelector('[data-checkout-empty]');
  const error = form.querySelector('[data-order-error]');
  const submit = form.querySelector('button[type="submit"]');
  const confirmation = root.querySelector('[data-order-confirmation]');
  const list = form.querySelector('.checkout__items');
  const template = document.querySelector('#checkout-item');
  let cart = new Map();
  let promo = '';
  let summary;
  let pendingQuote;
  let attempt = readAttempt();
  let currentPayload;
  let isSubmitting = false;

  function renderSummary(details) {
    summary = details;
    const rows = details.items.map((item) => {
      const row = template.content.firstElementChild.cloneNode(true);
      const { product } = cart.get(item.sku) ?? findVariant(item.sku);
      setProductImage(row.querySelector('img'), productGallery(product, item.color)[0]);
      row.querySelector('[data-item-name]').textContent = productName(product, item.color);
      row.querySelector('[data-item-variant]').textContent = `${sizes[item.size]} · ${colors[item.color][0]} · Qty ${item.quantity}`;
      row.querySelector('[data-item-price]').textContent = money(item.lineTotal);
      return row;
    });
    list.replaceChildren(...rows);
    form.querySelector('[data-subtotal]').textContent = money(details.subtotal);
    form.querySelector('[data-delivery]').textContent = money(details.delivery);
    form.querySelector('[data-total]').textContent = money(details.total);
    const discount = form.querySelector('[data-discount-row]');
    discount.hidden = !details.discountPercent;
    discount.querySelector('span').textContent = `Discount (-${details.discountPercent}%)`;
    form.querySelector('[data-discount]').textContent = `−${money(details.discount)}`;
    submit.disabled = false;
  }

  function showReceipt(receipt, purchase) {
    status.textContent = '';
    form.hidden = empty.hidden = true;
    form.reset();
    heading.textContent = 'Order Confirmed';
    confirmation.querySelector('[data-order-number]').textContent = receipt.number;
    confirmation.querySelector('[data-order-total]').textContent = money(receipt.total);
    confirmation.hidden = false;
    history.replaceState({ ...history.state, checkoutReceipt: receipt }, '');
    saveAttempt(null);
    attempt = null;
    if (purchase) {
      try {
        completeCart(purchase.items, purchase.promo);
      } catch {
        status.textContent = 'Your order was saved. Your browser could not clear the cart.';
      }
      heading.focus();
    }
  }

  async function recover() {
    if (!attempt) return false;
    const response = await fetch(siteUrl('api/orders/receipt'), {
      headers: { 'Idempotency-Key': attempt.key },
    });
    if (response.status === 404) return false;
    if (!response.ok) throw new Error('Could not check the last order');
    showReceipt(await response.json(), attempt);
    return true;
  }

  async function updateQuote() {
    pendingQuote?.abort();
    const controller = new AbortController();
    pendingQuote = controller;
    summary = undefined;
    submit.disabled = true;
    cart = readCart();
    promo = readPromo();
    form.hidden = !cart.size;
    empty.hidden = Boolean(cart.size);
    status.textContent = cart.size ? 'Checking order total…' : '';
    if (!cart.size) return;
    error.textContent = '';
    try {
      const details = await requestQuote(cart, promo, controller.signal);
      if (controller.signal.aborted) return;
      renderSummary(details);
    } catch (failure) {
      if (controller.signal.aborted) return;
      error.textContent = failure.code === 'STOCK_CHANGED'
        ? 'Some items are no longer available in the requested quantity. Return to the cart to update them.'
        : 'Could not calculate the order total. Return to the cart or refresh to try again.';
    } finally {
      if (!controller.signal.aborted) status.textContent = '';
    }
  }

  form.addEventListener('input', (event) => {
    event.target.removeAttribute('aria-invalid');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!summary || isSubmitting) return;
    isSubmitting = submit.disabled = true;
    error.textContent = '';
    status.textContent = 'Placing your order…';

    const items = [...cart].map(([sku, { quantity }]) => ({ sku, quantity }));
    const body = JSON.stringify({
      items, promo, expectedTotal: summary.total,
      customer: Object.fromEntries([...new FormData(form)].map(([field, value]) => [field, value.trim()])),
    });
    const fields = form.querySelectorAll('input');
    fields.forEach((field) => { field.readOnly = true; });

    try {
      const hash = await fingerprint(body);
      if (attempt && currentPayload !== body && (!hash || attempt.hash !== hash) && await recover()) return;
      if (!attempt || (currentPayload !== body && (!hash || attempt.hash !== hash))) {
        attempt = { key: createKey(), hash, items, promo };
        saveAttempt(attempt);
      }
      currentPayload = body;
      const response = await fetch(siteUrl('api/orders'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': attempt.key },
        body,
      });
      const result = await response.json();
      if (response.ok) {
        showReceipt(result, attempt);
        return;
      }

      if (result.code === 'TOTAL_CHANGED') {
        renderSummary(result.summary);
        error.textContent = 'The order total changed. Review the new total and place the order again.';
      } else if (result.code === 'STOCK_CHANGED') {
        summary = undefined;
        error.textContent = 'Stock changed while you were checking out. Return to the cart to update the quantities.';
      } else if (result.code === 'INVALID_CUSTOMER') {
        for (const field of result.fields) form.elements.namedItem(field).setAttribute('aria-invalid', 'true');
        const first = result.fields[0];
        error.textContent = errors[first];
        form.elements.namedItem(first).focus();
      } else {
        throw new Error('Could not place the order');
      }
    } catch {
      error.textContent = 'Could not confirm your order. Try again to check the result.';
    } finally {
      isSubmitting = false;
      if (confirmation.hidden) status.textContent = '';
      submit.disabled = !summary;
      fields.forEach((field) => { field.readOnly = false; });
    }
  });

  window.addEventListener('storage', (event) => {
    if (!isSubmitting && confirmation.hidden && [cartKey, promoKey, null].includes(event.key)) void updateQuote();
  });

  async function start() {
    if (history.state?.checkoutReceipt) {
      showReceipt(history.state.checkoutReceipt);
      return;
    }
    if (await recover()) return;
    await loadCatalog();
    await updateQuote();
  }

  start().catch(() => {
    status.textContent = 'Could not load checkout. Refresh to try again.';
  });
}

const root = document.querySelector('[data-checkout]');
if (root) initCheckout(root);
