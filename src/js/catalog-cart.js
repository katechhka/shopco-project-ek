import { findVariant, siteUrl } from './catalog-data.js';

export const cartKey = 'shop-co:cart:v1';
export const promoKey = 'shop-co:promo:v1';

function readLocalList(storageKey) {
  try {
    const records = JSON.parse(localStorage.getItem(storageKey));
    return Array.isArray(records) ? records : [];
  } catch {
    return [];
  }
}

export function hasCartItems() {
  return readLocalList(cartKey).some((entry) =>
    typeof entry?.sku === 'string' && Number.isSafeInteger(entry.quantity) && entry.quantity > 0);
}

export function readCart() {
  const cart = new Map();
  for (const entry of readLocalList(cartKey)) {
    const item = findVariant(entry?.sku);
    if (item && Number.isSafeInteger(entry.quantity) && entry.quantity > 0) {
      cart.set(entry.sku, { ...item, quantity: entry.quantity });
    }
  }
  return cart;
}

export function setCartQuantity(cart, sku, quantity) {
  const item = findVariant(sku);
  const previous = cart.get(sku)?.quantity ?? 0;
  if (!item || !Number.isSafeInteger(quantity) || quantity < 0) return;
  if (quantity > item.variant.stock && quantity >= previous) return;

  if (quantity) cart.set(sku, { ...item, quantity });
  else cart.delete(sku);

  const records = [...cart].map(([sku, { quantity }]) => ({ sku, quantity }));
  localStorage.setItem(cartKey, JSON.stringify(records));
  window.dispatchEvent(new Event('cart:change'));
}

export function readPromo() {
  try {
    return localStorage.getItem(promoKey) ?? '';
  } catch {
    return '';
  }
}

export function savePromo(code) {
  if (code) localStorage.setItem(promoKey, code);
  else localStorage.removeItem(promoKey);
  window.dispatchEvent(new Event('cart:change'));
}

export function completeCart(purchased, promo) {
  const quantities = new Map(purchased.map(({ sku, quantity }) => [sku, quantity]));
  const remaining = readLocalList(cartKey)
    .filter((item) => typeof item?.sku === 'string' && Number.isSafeInteger(item.quantity))
    .map(({ sku, quantity }) => ({ sku, quantity: quantity - (quantities.get(sku) ?? 0) }))
    .filter(({ quantity }) => quantity > 0);
  if (remaining.length) localStorage.setItem(cartKey, JSON.stringify(remaining));
  else localStorage.removeItem(cartKey);
  if (!remaining.length && readPromo() === promo) localStorage.removeItem(promoKey);
  window.dispatchEvent(new Event('cart:change'));
}

export async function requestQuote(cart, promo, signal) {
  const items = [...cart].map(([sku, { quantity }]) => ({ sku, quantity }));
  const response = await fetch(siteUrl('api/cart/quote'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items, promo }),
    signal,
  });
  if (!response.ok) {
    const error = new Error('Could not calculate the cart.');
    if (response.status === 409 || response.status === 422) {
      const failure = await response.json();
      error.code = failure.code;
      error.issues = failure.issues;
    }
    throw error;
  }
  return response.json();
}

export const cart = {
  add(variant, quantity) {
    const items = readCart();
    const current = items.get(variant.sku)?.quantity ?? 0;
    if (current + quantity > variant.stock) {
      return `${current} already in your cart. Only ${variant.stock} available in this size and color.`;
    }
    try {
      setCartQuantity(items, variant.sku, current + quantity);
      return 'Added to your cart.';
    } catch {
      return 'Could not save the cart. Check browser storage settings.';
    }
  },
};
