let openControl;
let nextId = 0;

export function closeSelect() {
  openControl?.close();
}

document.addEventListener('pointerdown', (event) => {
  if (openControl && !openControl.root.contains(event.target)) closeSelect();
});
window.addEventListener('resize', closeSelect);

export function initSelect(select, component) {
  if (!select || select.hidden) return;
  const root = document.querySelector(`#${component}`).content.firstElementChild.cloneNode(true);
  const trigger = root.querySelector('button');
  const value = root.querySelector('[data-select-value]');
  const menu = root.querySelector('[role="listbox"]');
  const label = select.getAttribute('aria-labelledby');
  const id = `${component}-${++nextId}`;

  menu.id = id;
  value.id = `${id}-value`;
  trigger.id = `${id}-trigger`;
  if (select.id) {
    const fieldLabel = select.labels[0];
    if (fieldLabel?.htmlFor === select.id) fieldLabel.htmlFor = trigger.id;
  }
  menu.setAttribute('aria-labelledby', label);
  trigger.setAttribute('aria-controls', id);
  trigger.setAttribute('aria-labelledby', `${label} ${value.id}`);
  if (select.required) trigger.setAttribute('aria-required', 'true');

  const options = [...select.options]
    .filter((option) => !option.disabled && !(select.required && !option.value))
    .map((option, index) => {
      const item = document.createElement('div');
      item.className = `${component}__option`;
      item.id = `${id}-option-${index}`;
      item.dataset.value = option.value;
      item.setAttribute('role', 'option');
      item.textContent = option.textContent;
      return item;
    });
  menu.append(...options);
  let active = 0;

  function sync() {
    value.textContent = select.selectedOptions[0]?.textContent ?? '';
    options.forEach((option) => option.setAttribute('aria-selected', String(option.dataset.value === select.value)));
    if (select.validity.valid) trigger.removeAttribute('aria-invalid');
  }

  function highlight(index) {
    active = (index + options.length) % options.length;
    const chosen = options[active];
    options.forEach((option) => option.classList.toggle('--active', option === chosen));
    trigger.setAttribute('aria-activedescendant', chosen.id);
    const top = chosen.offsetTop;
    const bottom = top + chosen.offsetHeight;
    if (top < menu.scrollTop) menu.scrollTop = top;
    else if (bottom > menu.scrollTop + menu.clientHeight) menu.scrollTop = bottom - menu.clientHeight;
  }

  function close() {
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    trigger.removeAttribute('aria-activedescendant');
    if (openControl?.root === root) openControl = undefined;
  }

  function open(fallback = 0) {
    if (!options.length) return;
    closeSelect();
    const box = trigger.getBoundingClientRect();
    const dialog = trigger.closest('dialog')?.getBoundingClientRect();
    const above = box.top - Math.max(0, dialog?.top ?? 0);
    const below = Math.min(innerHeight, dialog?.bottom ?? innerHeight) - box.bottom;
    const useAbove = below < 220 && above > below;
    root.classList.toggle('--above', useAbove);
    root.style.setProperty('--select-menu-space', `${Math.max(44, (useAbove ? above : below) - 8)}px`);
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    openControl = { root, close };
    const selected = options.findIndex((option) => option.dataset.value === select.value);
    highlight(selected === -1 ? fallback : selected);
  }

  function choose(option) {
    const next = option.dataset.value;
    const changed = select.value !== next;
    select.value = next;
    trigger.focus({ preventScroll: true });
    close();
    if (changed) select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  trigger.addEventListener('click', () => {
    trigger.focus({ preventScroll: true });
    if (menu.hidden) open();
    else close();
  });
  trigger.addEventListener('blur', close);
  trigger.addEventListener('keydown', (event) => {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        event.preventDefault();
        if (menu.hidden) open(event.key === 'ArrowDown' ? 0 : options.length - 1);
        else highlight(active + (event.key === 'ArrowDown' ? 1 : -1));
        break;
      case 'Home':
      case 'End':
        if (menu.hidden) return;
        event.preventDefault();
        highlight(event.key === 'Home' ? 0 : options.length - 1);
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (menu.hidden) open();
        else choose(options[active]);
        break;
      case 'Escape':
        if (menu.hidden) return;
        event.preventDefault();
        event.stopPropagation();
        close();
        break;
      case 'Tab':
        close();
        break;
      default:
        if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey || !options.length) return;
        if (menu.hidden) open();
        const match = options.findIndex((option) => option.textContent.toLowerCase().startsWith(event.key.toLowerCase()));
        if (match !== -1) highlight(match);
    }
  });
  // Keep keyboard focus on the combobox while a mouse option is being clicked.
  menu.addEventListener('mousedown', (event) => {
    if (event.target.closest('[role="option"]')) event.preventDefault();
  });
  menu.addEventListener('click', (event) => {
    const option = event.target.closest('[role="option"]');
    if (option) choose(option);
  });
  select.addEventListener('change', sync);
  select.form?.addEventListener('reset', () => {
    queueMicrotask(() => {
      close();
      sync();
      trigger.removeAttribute('aria-invalid');
    });
  });
  select.addEventListener('invalid', (event) => {
    event.preventDefault();
    trigger.setAttribute('aria-invalid', 'true');
    trigger.focus();
    if (menu.hidden) open();
  });

  sync();
  select.hidden = true;
  select.after(root);
}
