import '../css/admin.styl';
import { colors, money, sections, sizes, types } from './catalog-data.js';
import { closeSelect, initSelect } from './select.js';
import { buildProductEditor } from './admin-product.js';

const apiRoot = new URL('../api/admin/', location.href);
const labels = {
  placed: 'New', processing: 'Processing', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled',
};
const messages = {
  INVALID_CREDENTIALS: 'Email or password is incorrect.',
  TRY_LATER: 'Too many sign-in attempts. Try again later.',
  ORIGIN_NOT_ALLOWED: 'This address is not configured for admin access.',
  INVALID_PRODUCT: 'Check the name, description and prices. The original price must be higher than the current price.',
  PRODUCT_CHANGED: 'This product changed in another session. Close and reopen it before editing again.',
  INVALID_STOCK: 'Use whole numbers from 0 to 1,000,000 for stock quantities.',
  STOCK_CHANGED: 'Stock changed since this item was opened. Close and reopen it to see current quantities.',
  STATUS_CHANGED: 'The order status changed. Close and reopen the order to see the current status.',
  INVALID_VARIANTS: 'Add valid sizes and stock, with at least one photo for each colour.',
  INVALID_IMAGE: 'Could not save one of the photos. Use JPG, PNG or WebP images.',
  PRODUCT_EXISTS: 'This product was already created. Close the editor and reopen it from the product list.',
  PRODUCT_NOT_FOUND: 'This product is no longer available.',
  CONTACT_NOT_FOUND: 'This message could not be found.',
};
const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

const app = document.querySelector('[data-admin]');
const appStatus = app.querySelector('[data-app-status]');
const retry = app.querySelector('[data-session-retry]');
const login = app.querySelector('[data-login]');
const loginForm = app.querySelector('[data-login-form]');
const loginError = app.querySelector('[data-login-error]');
const dashboard = app.querySelector('[data-dashboard]');
const heading = app.querySelector('[data-dashboard-title]');
const orders = app.querySelector('[data-orders]');
const products = app.querySelector('[data-products]');
const contacts = app.querySelector('[data-contacts]');
const subscribers = app.querySelector('[data-subscribers]');
const orderRows = app.querySelector('[data-order-rows]');
const productRows = app.querySelector('[data-product-rows]');
const contactRows = app.querySelector('[data-contact-rows]');
const subscriberRows = app.querySelector('[data-subscriber-rows]');
const subscriberPagination = app.querySelector('[data-subscriber-pagination]');
const subscriberPrevious = app.querySelector('[data-subscriber-prev]');
const subscriberNext = app.querySelector('[data-subscriber-next]');
const contactPagination = app.querySelector('[data-contact-pagination]');
const contactPrevious = app.querySelector('[data-contact-prev]');
const contactNext = app.querySelector('[data-contact-next]');
const createProduct = app.querySelector('[data-create-product]');
const logout = document.querySelector('[data-logout]');
const dialog = document.querySelector('.admin-dialog');
const editorTitle = dialog.querySelector('[data-editor-title]');
const editorStatus = dialog.querySelector('[data-editor-status]');
const editorContent = dialog.querySelector('[data-editor-content]');
const filter = app.querySelector('[data-status-filter]');
const pagination = app.querySelector('[data-pagination]');
const previous = pagination.querySelector('[data-prev]');
const next = pagination.querySelector('[data-next]');
initSelect(filter, 'admin-select');

let view = 'orders';
let page = 1;
let listRequest;
let detailRequest;
let opener;

async function request(path, { method = 'GET', body, signal } = {}) {
  let response;
  let data;
  try {
    response = await fetch(new URL(path, apiRoot), {
      method, signal,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 204) return null;
    data = await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('The admin service is unavailable. Please try again.');
  }
  if (!response.ok) {
    if (response.status === 401 && path !== 'session') showLogin(true);
    throw Object.assign(new Error(messages[data.code] ?? 'Could not complete the request. Try again.'), { status: response.status });
  }
  return data;
}

function message(element, text = '', failed = false) {
  element.textContent = text;
  element.toggleAttribute('data-error', failed);
}

function showLogin(expired = false) {
  listRequest?.abort();
  detailRequest?.abort();
  if (dialog.open) dialog.close();
  editorContent.replaceChildren();
  orderRows.replaceChildren();
  productRows.replaceChildren();
  contactRows.replaceChildren();
  subscriberRows.replaceChildren();
  dashboard.hidden = logout.hidden = true;
  login.hidden = false;
  appStatus.textContent = '';
  message(loginError, expired ? 'Your session ended. Sign in again.' : '', expired);
  if (expired) loginForm.elements.email.focus();
}

function showDashboard(account) {
  loginForm.reset();
  login.hidden = true;
  dashboard.hidden = logout.hidden = false;
  appStatus.textContent = '';
  dashboard.querySelector('[data-admin-email]').textContent = account.email;
  setView('orders');
}

function setView(name) {
  view = name;
  page = 1;
  heading.textContent = { orders: 'Orders', products: 'Products', contacts: 'Messages', subscribers: 'Subscribers' }[view];
  for (const tab of dashboard.querySelectorAll('[data-view]')) {
    if (tab.dataset.view === view) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  orders.hidden = view !== 'orders';
  products.hidden = view !== 'products';
  contacts.hidden = view !== 'contacts';
  subscribers.hidden = view !== 'subscribers';
  void loadList();
}

function cell(row, value, className = '') {
  const td = row.insertCell();
  td.className = className;
  if (typeof value === 'string') td.textContent = value;
  else td.append(value);
  return td;
}

function editorButton(text, id, secondary) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'admin-table__primary';
  button.dataset.edit = id;
  button.textContent = text;
  if (secondary) {
    const note = document.createElement('span');
    note.className = 'admin-table__secondary';
    note.textContent = secondary;
    button.append(note);
  }
  return button;
}

function renderOrders(data) {
  orderRows.replaceChildren();
  for (const order of data.orders) {
    const row = orderRows.insertRow();
    const badge = document.createElement('span');
    badge.className = 'admin-badge';
    badge.dataset.status = order.status;
    badge.textContent = labels[order.status];
    cell(row, editorButton(order.number, order.id, null));
    cell(row, order.customerName);
    cell(row, date.format(new Date(order.createdAt)), '--wide');
    cell(row, money(order.total), '--wide');
    cell(row, badge);
  }
  pagination.hidden = !data.hasNext && data.page === 1;
  previous.disabled = data.page <= 1;
  next.disabled = !data.hasNext;
  pagination.querySelector('[data-page]').textContent = `Page ${data.page}`;
}

function renderProducts(data) {
  productRows.replaceChildren();
  for (const product of data.products) {
    const row = productRows.insertRow();
    cell(row, editorButton(product.name, product.sku, product.sku));
    cell(row, sections[product.section], '--wide');
    cell(row, money(product.price));
    cell(row, String(product.stock));
  }
}

const contactTopics = { order: 'My order', delivery: 'Delivery', return: 'Returns and exchanges', product: 'Product and sizing', other: 'Something else' };

function renderContacts(data) {
  contactRows.replaceChildren();
  for (const contact of data.contacts) {
    const row = contactRows.insertRow();
    cell(row, editorButton(contact.customerName, contact.id, contact.email));
    cell(row, contactTopics[contact.topic] ?? contact.topic);
    cell(row, date.format(new Date(contact.createdAt)), '--wide');
  }
  contactPagination.hidden = !data.hasNext && data.page === 1;
  contactPrevious.disabled = data.page <= 1;
  contactNext.disabled = !data.hasNext;
  contactPagination.querySelector('[data-contact-page]').textContent = `Page ${data.page}`;
}

function renderSubscribers(data) {
  subscriberRows.replaceChildren();
  for (const subscriber of data.subscribers) {
    const row = subscriberRows.insertRow();
    cell(row, subscriber.email);
    cell(row, date.format(new Date(subscriber.subscribedAt)));
  }
  subscriberPagination.hidden = !data.hasNext && data.page === 1;
  subscriberPrevious.disabled = data.page <= 1;
  subscriberNext.disabled = !data.hasNext;
  subscriberPagination.querySelector('[data-subscriber-page]').textContent = `Page ${data.page}`;
}

async function loadList() {
  listRequest?.abort();
  const controller = new AbortController();
  listRequest = controller;
  const currentView = view;
  const section = { orders, products, contacts, subscribers }[currentView];
  const status = section.querySelector('.admin-panel__empty');
  const rows = section.querySelector('tbody');
  const orderView = currentView === 'orders';
  const contactView = currentView === 'contacts';
  const subscriberView = currentView === 'subscribers';
  const params = new URLSearchParams({ status: filter.value, page });
  section.setAttribute('aria-busy', 'true');
  if (!rows.children.length) message(status, 'Loading…');
  try {
    const path = {
      orders: `orders?${params}`, contacts: `contacts?page=${page}`,
      subscribers: `subscribers?page=${page}`, products: 'products',
    }[currentView];
    const data = await request(path, { signal: controller.signal });
    if (controller.signal.aborted) return;
    const focused = rows.contains(document.activeElement) ? document.activeElement.dataset.edit : null;
    if (orderView) {
      renderOrders(data);
      status.textContent = data.orders.length ? '' : 'No orders found.';
    } else if (contactView) {
      renderContacts(data);
      message(status, data.contacts.length ? '' : 'No messages yet.');
    } else if (subscriberView) {
      renderSubscribers(data);
      message(status, data.subscribers.length ? '' : 'No subscribers yet.');
    } else {
      renderProducts(data);
      status.textContent = data.products.length ? '' : 'No products found.';
    }
    if (focused) {
      (rows.querySelector(`[data-edit="${CSS.escape(focused)}"]`) ?? heading).focus({ preventScroll: true });
    }
  } catch (failure) {
    if (controller.signal.aborted) return;
    rows.replaceChildren();
    if (orderView) pagination.hidden = true;
    if (contactView) contactPagination.hidden = true;
    if (subscriberView) subscriberPagination.hidden = true;
    message(status, failure.message, true);
  } finally {
    if (!controller.signal.aborted) section.removeAttribute('aria-busy');
  }
}

function makeLine(name, text, amount) {
  const row = document.createElement('li');
  row.className = 'admin-line';
  const description = document.createElement('div');
  description.textContent = name;
  const detail = document.createElement('small');
  detail.textContent = text;
  const price = document.createElement('strong');
  price.textContent = amount;
  description.append(detail);
  row.append(description, price);
  return row;
}

async function save(form, run) {
  const button = form.querySelector('button[type="submit"]');
  if (button.disabled) return;
  const fields = [...form.querySelectorAll('input, select, textarea, button[type="button"], [role="combobox"]')].filter((field) => !field.disabled);
  button.disabled = true;
  fields.forEach((field) => { field.disabled = true; });
  const status = form.querySelector('[data-save-status]');
  message(status, 'Saving…');
  try {
    await run();
    message(status, 'Saved.');
    if (!dashboard.hidden) void loadList();
  } catch (failure) {
    message(status, failure.message, true);
  } finally {
    button.disabled = false;
    fields.forEach((field) => { field.disabled = false; });
  }
}

function renderOrder(order) {
  const node = document.querySelector('#admin-order').content.firstElementChild.cloneNode(true);
  const orderFields = {
    customerName: order.customerName, email: order.email, phone: order.phone,
    deliveryAddress: [order.address, order.city, order.postalCode].join(', '),
    date: date.format(new Date(order.createdAt)), status: labels[order.status],
    subtotal: money(order.subtotal), promo: order.promo, discount: `−${money(order.discount)}`,
    delivery: money(order.delivery), total: money(order.total),
  };
  for (const field of node.querySelectorAll('[data-order-field]')) field.textContent = orderFields[field.dataset.orderField];
  node.querySelector('[data-promo-line]').hidden = !order.discount;
  node.querySelector('[data-order-items]').replaceChildren(...order.items.map((item) =>
    makeLine(item.name, `${item.sku} · ${sizes[item.size]} · ${colors[item.color]?.[0]} · Qty ${item.quantity}`, money(item.quantity * item.unitPrice)),
  ));
  const form = node.querySelector('[data-order-status-form]');
  form.hidden = !order.allowedStatuses.length;
  const select = form.elements.status;
  select.replaceChildren(new Option('Choose status', ''), ...order.allowedStatuses.map((status) => new Option(labels[status], status)));
  initSelect(select, 'admin-select');
  select.addEventListener('change', () => {
    form.querySelector('[data-cancel-note]').hidden = select.value !== 'cancelled';
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void save(form, async () => {
      const updated = await request(`orders/${order.id}/status`, {
        method: 'PATCH', body: { previous: order.status, status: select.value },
      });
      if (dialog.open && editorContent.contains(node)) {
        renderOrder(updated);
        message(editorStatus, 'Order status saved.');
        dialog.querySelector('[data-close-editor]').focus();
      }
    });
  });
  editorTitle.textContent = order.number;
  editorContent.replaceChildren(node);
}

function renderProduct(product) {
  const node = buildProductEditor(product, {
    request, save, message,
    onSaved(updated) {
      if (!dialog.open || !editorContent.contains(node)) return;
      opener = updated.sku;
      renderProduct(updated);
      message(editorStatus, 'Product saved.');
      dialog.querySelector('[data-close-editor]').focus();
    },
    onDeleted() {
      if (dialog.open) dialog.close();
      void loadList();
    },
  });
  editorTitle.textContent = product?.name ?? 'Add product';
  editorContent.replaceChildren(node);
}

function renderContact(contact) {
  const node = document.querySelector('#admin-contact').content.firstElementChild.cloneNode(true);
  const fields = {
    ...contact,
    topic: contactTopics[contact.topic] ?? contact.topic,
    date: date.format(new Date(contact.createdAt)),
    orderNumber: contact.orderNumber || '—',
  };
  for (const field of node.querySelectorAll('[data-contact-field]')) {
    field.textContent = fields[field.dataset.contactField];
  }
  editorTitle.textContent = 'Contact message';
  editorContent.replaceChildren(node);
}

function openCreateProduct() {
  opener = undefined;
  message(editorStatus);
  renderProduct(null);
  dialog.showModal();
}

async function openEditor(button) {
  opener = button.dataset.edit;
  editorTitle.textContent = { orders: 'Order details', products: 'Edit product', contacts: 'Contact message' }[view];
  message(editorStatus, 'Loading…');
  editorContent.replaceChildren();
  dialog.showModal();
  const controller = new AbortController();
  detailRequest = controller;
  const current = view;
  try {
    const data = await request(`${current}/${encodeURIComponent(opener)}`, { signal: controller.signal });
    if (controller.signal.aborted) return;
    message(editorStatus);
    if (current === 'orders') renderOrder(data);
    else if (current === 'contacts') renderContact(data);
    else renderProduct(data);
  } catch (failure) {
    if (!controller.signal.aborted && dialog.open) message(editorStatus, failure.message, true);
  }
}

function isBackdrop(event) {
  if (event.target !== dialog) return false;
  const { left, top, right, bottom } = dialog.getBoundingClientRect();
  return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
}

let pressedBackdrop = false;
dialog.addEventListener('pointerdown', (event) => {
  pressedBackdrop = isBackdrop(event);
});
dialog.addEventListener('click', (event) => {
  if (pressedBackdrop && isBackdrop(event)) dialog.close();
  pressedBackdrop = false;
});

dialog.addEventListener('close', () => {
  closeSelect();
  detailRequest?.abort();
  editorContent.replaceChildren();
  if (!dashboard.hidden) {
    (dashboard.querySelector(`[data-edit="${CSS.escape(opener ?? '')}"]`) ?? (view === 'products' ? createProduct : heading)).focus({ preventScroll: true });
  }
});

dashboard.addEventListener('click', (event) => {
  const tab = event.target.closest('[data-view]');
  const edit = event.target.closest('[data-edit]');
  if (tab && tab.dataset.view !== view) setView(tab.dataset.view);
  if (edit) void openEditor(edit);
  if (event.target.closest('[data-create-product]')) openCreateProduct();
});

filter.addEventListener('change', () => {
  page = 1;
  void loadList();
});
previous.addEventListener('click', () => {
  page -= 1;
  void loadList();
});
next.addEventListener('click', () => {
  page += 1;
  void loadList();
});
contactPrevious.addEventListener('click', () => {
  page -= 1;
  void loadList();
});
contactNext.addEventListener('click', () => {
  page += 1;
  void loadList();
});
subscriberPrevious.addEventListener('click', () => {
  page -= 1;
  void loadList();
});
subscriberNext.addEventListener('click', () => {
  page += 1;
  void loadList();
});

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = loginForm.querySelector('button');
  button.disabled = true;
  message(loginError, 'Signing in…');
  try {
    const account = await request('session', { method: 'POST', body: Object.fromEntries(new FormData(loginForm)) });
    message(loginError);
    showDashboard(account);
    heading.focus();
  } catch (failure) {
    loginForm.elements.password.value = '';
    loginForm.elements.password.focus();
    message(loginError, failure.message, true);
  } finally {
    button.disabled = false;
  }
});

logout.addEventListener('click', async () => {
  logout.disabled = true;
  try {
    await request('session', { method: 'DELETE' });
    showLogin();
    loginForm.elements.email.focus();
  } catch (failure) {
    if (failure.status === 401) showLogin(true);
    else message(appStatus, failure.message, true);
  } finally {
    logout.disabled = false;
  }
});

function checkSession() {
  retry.hidden = true;
  message(appStatus, 'Checking your session…');
  request('session').then(showDashboard).catch((failure) => {
    if (failure.status === 401) showLogin();
    else {
      message(appStatus, failure.message, true);
      retry.hidden = false;
    }
  });
}

retry.addEventListener('click', checkSession);
window.addEventListener('pagehide', () => {
  if (dialog.open) dialog.close();
  dashboard.hidden = logout.hidden = true;
  editorContent.replaceChildren();
  orderRows.replaceChildren();
  productRows.replaceChildren();
  contactRows.replaceChildren();
  subscriberRows.replaceChildren();
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) checkSession();
});

checkSession();
