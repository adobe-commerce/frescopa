import { loadCSS } from '../../scripts/aem.js';

const CHAT_ICON = '<svg class="sa-launcher-icon sa-launcher-icon--chat" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-6.5L8 21v-3.5H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z"/><circle cx="8" cy="11" r="1.1"/><circle cx="12" cy="11" r="1.1"/><circle cx="16" cy="11" r="1.1"/></svg>';
const CLOSE_ICON = '<svg class="sa-launcher-icon sa-launcher-icon--close" viewBox="0 0 24 24" aria-hidden="true"><path d="M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19l5.6-5.6 5.6 5.6 1.4-1.4-5.6-5.6L19 6.4 17.6 5 12 10.6z"/></svg>';

function wasOpen() {
  try {
    return sessionStorage.getItem('shopping-assistant:open') === 'true';
  } catch (e) {
    return false;
  }
}

/**
 * Adds the floating chat bubble (bottom-right) that opens the shopping assistant panel.
 * The chat itself is only loaded on first click, or when it was open on the previous page.
 */
export default async function initLauncher() {
  if (document.querySelector('.shopping-assistant-launcher')) return;
  await loadCSS(new URL('./shopping-assistant.css', import.meta.url).href);

  const launcher = document.createElement('button');
  launcher.type = 'button';
  launcher.className = 'shopping-assistant-launcher';
  launcher.setAttribute('aria-label', 'Chat with the Fréscopa shopping assistant');
  launcher.setAttribute('aria-controls', 'shopping-assistant-panel');
  launcher.setAttribute('aria-expanded', 'false');
  launcher.innerHTML = CHAT_ICON + CLOSE_ICON;
  launcher.addEventListener('click', async () => {
    const { togglePanel } = await import('./assistant-panel.js');
    togglePanel();
  });
  document.body.append(launcher);

  if (wasOpen()) {
    const { openPanel } = await import('./assistant-panel.js');
    openPanel();
  }
}
