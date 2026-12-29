import { siteUrl } from './catalog-data.js';

const menu = document.querySelector('.header__nav');
const toggle = document.querySelector('[data-menu-toggle]');

function closeMenu() {
  if (!menu || !toggle) return;
  menu.classList.remove('--open');
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-label', 'Open menu');
  setDropdown(false);
}

toggle?.addEventListener('click', () => {
  const open = toggle.getAttribute('aria-expanded') !== 'true';
  if (!open) return closeMenu();
  menu?.classList.add('--open');
  toggle.setAttribute('aria-expanded', 'true');
  toggle.setAttribute('aria-label', 'Close menu');
  menu?.querySelector('a')?.focus({ preventScroll: true });
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && dropdownToggle?.getAttribute('aria-expanded') === 'true') {
    setDropdown(false);
    dropdownToggle.focus();
    return;
  }
  if (event.key === 'Escape' && toggle?.getAttribute('aria-expanded') === 'true') {
    closeMenu();
    toggle.focus();
  }
});

const dropdown = document.querySelector('.header__dropdown');
const dropdownToggle = dropdown?.querySelector('.header__dropdown-toggle');
const dropdownMenu = dropdown?.querySelector('.header__dropdown-menu');
const desktopHover = window.matchMedia('(min-width: 1280px) and (hover: hover)');

function setDropdown(open) {
  if (!dropdownToggle || !dropdownMenu) return;
  dropdownToggle.setAttribute('aria-expanded', String(open));
  dropdownMenu.hidden = !open;
}

dropdownToggle?.addEventListener('click', () => {
  setDropdown(dropdownToggle.getAttribute('aria-expanded') !== 'true');
});
dropdown?.addEventListener('mouseenter', () => {
  if (desktopHover.matches) setDropdown(true);
});
dropdown?.addEventListener('mouseleave', () => {
  if (desktopHover.matches && !dropdown.contains(document.activeElement)) setDropdown(false);
});
dropdown?.addEventListener('focusout', (event) => {
  if (!dropdown.contains(event.relatedTarget)) setDropdown(false);
});
document.addEventListener('click', (event) => {
  if (!dropdown?.contains(event.target)) setDropdown(false);
});
desktopHover.addEventListener('change', () => setDropdown(false));

menu?.addEventListener('click', (event) => {
  if (event.target.closest('a')) closeMenu();
});

window.matchMedia('(min-width: 1280px)').addEventListener('change', () => {
  closeMenu();
  if (search?.open) {
    search.close();
    document.querySelector('.header__search input')?.focus({ preventScroll: true });
  }
});
document.querySelector('[data-promo-close]')?.addEventListener('click', () => {
  document.querySelector('.promo')?.remove();
});

const search = document.querySelector('.search-dialog');
document.querySelector('[data-search-toggle]')?.addEventListener('click', () => {
  closeMenu();
  search?.showModal();
});
search?.addEventListener('click', (event) => {
  if (event.target !== search) return;
  const { left, right, top, bottom } = search.getBoundingClientRect();
  const { clientX: x, clientY: y } = event;
  if (x < left || x > right || y < top || y > bottom) search.close();
});
document.querySelector('[data-search-close]')?.addEventListener('click', () => {
  search?.close();
});

for (const button of document.querySelectorAll('[data-search-clear]')) {
  const input = button.previousElementSibling;
  button.addEventListener('click', () => {
    input.focus();
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const newsletter = document.querySelector('.newsletter__form');
if (newsletter) {
  const email = newsletter.elements.email;
  const button = newsletter.querySelector('[type="submit"]');
  const status = newsletter.querySelector('[role="status"]');

  function showStatus(text, failed = false) {
    status.hidden = false;
    status.classList.toggle('--error', failed);
    status.textContent = text;
  }

  email.addEventListener('input', () => {
    email.removeAttribute('aria-invalid');
    if (!button.disabled) status.hidden = true;
  });

  email.addEventListener('invalid', () => {
    email.setAttribute('aria-invalid', 'true');
    showStatus('Please enter a valid email address.', true);
  });

  newsletter.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (button.disabled || !newsletter.reportValidity()) return;
    const address = email.value.trim();
    button.disabled = true;
    email.readOnly = true;
    showStatus('Subscribing…');
    try {
      const response = await fetch(siteUrl('api/newsletter'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: address }),
      });
      const result = await response.json();
      if (response.status === 400 && result.code === 'INVALID_EMAIL') {
        email.setAttribute('aria-invalid', 'true');
        showStatus('Please enter a valid email address.', true);
        return;
      }
      if (!response.ok || !result.subscribed) throw new Error('Subscription unavailable');
      newsletter.reset();
      showStatus('Thanks! Your subscription is registered.');
    } catch {
      showStatus('Could not subscribe. Please try again.', true);
    } finally {
      email.readOnly = false;
      button.disabled = false;
    }
  });
}
