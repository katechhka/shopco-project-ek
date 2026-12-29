import { siteUrl } from './catalog-data.js';
import { initSelect } from './select.js';

const form = document.querySelector('[data-contact-form]');

if (form) {
  const status = form.querySelector('[data-contact-status]');
  const button = form.querySelector('[type="submit"]');
  const topic = new URLSearchParams(location.search).get('topic');
  if ([...form.elements.topic.options].some((option) => option.value === topic)) {
    form.elements.topic.value = topic;
  }
  initSelect(form.elements.topic, 'support-select');

  let previousPayload = '';
  let key;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (button.disabled || !form.reportValidity()) return;
    const fields = Object.fromEntries(new FormData(form));
    const payload = JSON.stringify(fields);
    if (previousPayload !== payload) {
      key = crypto.randomUUID();
      previousPayload = payload;
    }
    button.disabled = true;
    status.hidden = false;
    status.classList.remove('--error');
    status.textContent = 'Saving your message…';
    try {
      const response = await fetch(siteUrl('api/contact'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...fields, key }),
      });
      const result = await response.json();
      if (!response.ok || !result.reference) {
        throw new Error('Could not save the message.');
      }
      status.textContent = 'Your message has been saved. Reference: ' + result.reference;
      if (JSON.stringify(Object.fromEntries(new FormData(form))) === payload) form.reset();
      previousPayload = '';
      key = undefined;
    } catch {
      status.classList.add('--error');
      status.textContent = 'We could not save your message. Please try again.';
    } finally {
      button.disabled = false;
    }
  });
}
