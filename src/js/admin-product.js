import { colors, productGallery, sections, sizes, types } from './catalog-data.js';
import { initSelect } from './select.js';

const photoLimit = 6;

function photoUrl(photo) {
  if (photo.data) return `data:image/webp;base64,${photo.data}`;
  if (photo.file.startsWith('uploads/')) {
    return new URL(`../api/media/${photo.file.slice(8, -5)}`, location.href);
  }
  return new URL(`../images/${photo.file}`, location.href);
}

async function imageData(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) {
    throw new Error('Choose a JPEG, PNG or WebP file under 20 MB.');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const ratio = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', .86));
    if (!blob || blob.type !== 'image/webp' || blob.size > 2100000) throw new Error('Could not optimise this photo.');
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    return { data };
  } finally {
    bitmap.close();
  }
}

function photoButton(text, handler) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'admin-photo__action';
  button.textContent = text;
  button.addEventListener('click', handler);
  return button;
}

function renderPhotos(group, panel) {
  const list = panel.querySelector('[data-photos]');
  list.replaceChildren(...group.photos.map((photo, index) => {
    const item = document.createElement('div');
    item.className = 'admin-photo';
    const image = document.createElement('img');
    image.src = photoUrl(photo);
    image.alt = photo.alt ?? `Photo ${index + 1}`;
    const actions = document.createElement('div');
    actions.className = 'admin-photo__actions';
    if (index === 0) {
      const cover = document.createElement('span');
      cover.textContent = 'Cover';
      actions.append(cover);
    } else {
      actions.append(photoButton('Make cover', () => {
        group.photos.unshift(...group.photos.splice(index, 1));
        renderPhotos(group, panel);
      }));
    }
    const remove = photoButton('Remove', () => {
      group.photos.splice(index, 1);
      renderPhotos(group, panel);
    });
    remove.setAttribute('aria-label', `Remove photo ${index + 1}`);
    actions.append(remove);
    item.append(image, actions);
    return item;
  }));
}

function createColorPanel(color, product, onBusy) {
  const panel = document.querySelector('#admin-color-group').content.firstElementChild.cloneNode(true);
  panel.dataset.color = color;
  panel.querySelector('[data-color-heading]').textContent = colors[color][0];
  const oldVariants = product?.variants.filter((variant) => variant.color === color) ?? [];
  const photos = oldVariants.length ? productGallery(product, color).map((photo) => ({ ...photo })) : [];
  const group = { panel, photos, rows: [] };
  for (const size of Object.keys(sizes)) {
    const existing = oldVariants.find((variant) => variant.size === size);
    const row = document.createElement('div');
    row.className = 'admin-size-row';
    const label = document.createElement('label');
    label.className = 'admin-size-row__choice';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = Boolean(existing);
    const text = document.createElement('span');
    text.textContent = size;
    label.append(checkbox, text);
    const stock = document.createElement('input');
    stock.type = 'number';
    stock.min = '0';
    stock.max = '1000000';
    stock.step = '1';
    stock.value = existing?.stock ?? 0;
    stock.required = true;
    stock.disabled = !checkbox.checked;
    stock.setAttribute('aria-label', `${colors[color][0]} ${size} stock`);
    checkbox.addEventListener('change', () => {
      stock.disabled = !checkbox.checked;
    });
    row.append(label, stock);
    panel.querySelector('[data-size-rows]').append(row);
    group.rows.push({ size, checkbox, stock });
  }
  const input = panel.querySelector('[data-upload-photos]');
  const status = panel.querySelector('[data-photo-status]');
  input.addEventListener('change', async () => {
    const files = [...input.files];
    input.value = '';
    if (!files.length) return;
    if (files.length + group.photos.length > photoLimit) {
      status.textContent = 'You can add up to 6 photos per colour.';
      return;
    }
    input.disabled = true;
    onBusy(1);
    status.textContent = 'Preparing photos…';
    try {
      for (const file of files) group.photos.push(await imageData(file));
      status.textContent = 'Photos ready to save.';
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'Could not read the photo.';
    } finally {
      renderPhotos(group, panel);
      input.disabled = false;
      onBusy(-1);
    }
  });
  renderPhotos(group, panel);
  return group;
}

export function buildProductEditor(product, { request, save, message, onSaved, onDeleted }) {
  const node = document.querySelector('#admin-product').content.firstElementChild.cloneNode(true);
  const form = node.querySelector('[data-product-form]');
  const status = node.querySelector('[data-save-status]');
  const submit = form.querySelector('[type="submit"]');
  const remove = form.querySelector('[data-delete-product]');
  const choices = form.querySelector('[data-color-choices]');
  const groupsRoot = form.querySelector('[data-color-groups]');
  const groups = new Map();
  let busy = 0;
  const createKey = crypto.randomUUID().replaceAll('-', '');
  const expected = product?.variants.map(({ sku, stock }) => ({ sku, stock })) ?? [];
  const usedColors = new Set(product?.variants.map(({ color }) => color) ?? []);
  form.elements.section.replaceChildren(...Object.entries(sections).map(([id, label]) => new Option(label, id)));
  form.elements.type.replaceChildren(...Object.entries(types).map(([id, label]) => new Option(label, id)));
  for (const field of ['name', 'description', 'section', 'type', 'price', 'oldPrice']) {
    if (product) form.elements[field].value = product[field] ?? '';
  }
  initSelect(form.elements.section, 'admin-select');
  initSelect(form.elements.type, 'admin-select');

  function updateBusy(count) {
    busy += count;
    submit.disabled = busy > 0;
    remove.disabled = busy > 0;
  }

  for (const [color, [name, shade]] of Object.entries(colors)) {
    const label = document.createElement('label');
    label.className = 'admin-color-choice';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = usedColors.has(color);
    const swatch = document.createElement('span');
    swatch.className = 'admin-color-choice__swatch';
    swatch.style.setProperty('--swatch', shade);
    const text = document.createElement('span');
    text.textContent = name;
    label.append(checkbox, swatch, text);
    choices.append(label);

    function toggle() {
      if (!groups.has(color) && checkbox.checked) {
        const group = createColorPanel(color, product, updateBusy);
        group.checkbox = checkbox;
        groups.set(color, group);
        groupsRoot.append(group.panel);
      }
      const group = groups.get(color);
      if (!group) return;
      group.panel.hidden = !checkbox.checked;
      for (const row of group.rows) {
        row.checkbox.disabled = !checkbox.checked;
        row.stock.disabled = !checkbox.checked || !row.checkbox.checked;
      }
    }
    checkbox.addEventListener('change', toggle);
    toggle();
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy || !form.reportValidity()) return;
    const originalOrder = [...usedColors];
    const selections = [...groups].filter(([, group]) => group.checkbox.checked)
      .sort(([left], [right]) => (originalOrder.includes(left) ? originalOrder.indexOf(left) : originalOrder.length) -
        (originalOrder.includes(right) ? originalOrder.indexOf(right) : originalOrder.length));
    if (!selections.length) {
      message(status, 'Select at least one colour.', true);
      return;
    }
    const variants = [];
    for (const [color, group] of selections) {
      const activeSizes = group.rows.filter(({ checkbox }) => checkbox.checked)
        .map(({ size, stock }) => ({ size, stock: stock.valueAsNumber }));
      if (!activeSizes.length || !group.photos.length) {
        message(status, `Add at least one size and one photo for ${colors[color][0]}.`, true);
        group.panel.scrollIntoView({ block: 'nearest' });
        return;
      }
      variants.push({
        color, sizes: activeSizes,
        photos: group.photos.map((photo) => photo.data ? { data: photo.data } : { file: photo.file }),
      });
    }
    if (variants.reduce((total, group) => total + group.photos.length, 0) > 32) {
      message(status, 'Choose no more than 32 photos per product.', true);
      return;
    }
    const maxPhotoBatch = Number(import.meta.env.VITE_MAX_IMAGE_BATCH || 36000000);
    if (variants.reduce((total, group) => total + group.photos.reduce((sum, photo) => sum + (photo.data?.length ?? 0), 0), 0) > maxPhotoBatch) {
      message(status, 'The new photos are too large to send together. Save fewer photos at a time.', true);
      return;
    }
    const values = Object.fromEntries(new FormData(form));
    const body = {
      ...values, price: Number(values.price), oldPrice: values.oldPrice ? Number(values.oldPrice) : null,
      revision: product?.revision ?? 0, createKey, expected, colors: variants,
    };
    void save(form, async () => {
      const updated = await request(product ? `products/${product.sku}` : 'products', {
        method: product ? 'PUT' : 'POST', body,
      });
      onSaved(updated);
    });
  });

  remove.hidden = !product;
  remove.addEventListener('click', async () => {
    if (busy || !product || !window.confirm(`Remove “${product.name}” from the store? Existing orders will be retained.`)) return;
    remove.disabled = submit.disabled = true;
    message(status, 'Removing product…');
    try {
      await request(`products/${product.sku}`, { method: 'DELETE', body: { revision: product.revision } });
      onDeleted();
    } catch (error) {
      message(status, error.message, true);
      remove.disabled = submit.disabled = false;
    }
  });
  return node;
}
