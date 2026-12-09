import { loadCSS } from '../../scripts/aem.js';
import createChat from './chat.js';

const OPEN_KEY = 'shopping-assistant:open';
let panel;
let chat;

function setOpenState(open) {
  document.querySelectorAll('[aria-controls="shopping-assistant-panel"]').forEach((trigger) => {
    trigger.setAttribute('aria-expanded', String(open));
  });
  try {
    if (open) sessionStorage.setItem(OPEN_KEY, 'true');
    else sessionStorage.removeItem(OPEN_KEY);
  } catch (e) {
    // Remembering the open state across pages is optional.
  }
}

function closePanel() {
  if (!panel?.open) return;
  panel.close();
  setOpenState(false);
}

async function createPanel() {
  await loadCSS(new URL('./shopping-assistant.css', import.meta.url).href);

  panel = document.createElement('dialog');
  panel.id = 'shopping-assistant-panel';
  panel.className = 'shopping-assistant-panel';
  panel.setAttribute('aria-label', 'Shopping Assistant');

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'sa-icon-button sa-close';
  close.setAttribute('aria-label', 'Close Shopping Assistant');
  close.addEventListener('click', closePanel);

  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePanel();
  });
  document.body.append(panel);
  chat = createChat(panel, { headerActions: [close] });
}

/** Opens the non-modal side panel so shoppers can keep browsing while chatting. */
export async function openPanel() {
  if (!panel) await createPanel();
  if (!panel.open) panel.show();
  setOpenState(true);
  // The chat was drawn while the panel was hidden (no height), so scroll once it is visible.
  chat.scrollToEnd();
  chat.focus();
}

export function togglePanel() {
  if (panel?.open) {
    closePanel();
    return Promise.resolve();
  }
  return openPanel();
}
