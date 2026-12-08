import { loadCSS } from '../../scripts/aem.js';
import { mountConcierge } from './brand-concierge.js';

let panel;

function setExpanded(expanded) {
  document.querySelectorAll('[aria-controls="brand-concierge-panel"]').forEach((trigger) => {
    trigger.setAttribute('aria-expanded', String(expanded));
  });
}

function closePanel() {
  if (!panel?.open) return;
  panel.close();
  setExpanded(false);
}

async function createPanel() {
  await loadCSS(new URL('./concierge-panel.css', import.meta.url).href);

  panel = document.createElement('dialog');
  panel.id = 'brand-concierge-panel';
  panel.className = 'brand-concierge-panel';
  panel.setAttribute('aria-label', 'Ask Fréscopa');

  const minimize = document.createElement('button');
  minimize.type = 'button';
  minimize.className = 'brand-concierge-panel-minimize';
  minimize.setAttribute('aria-label', 'Minimize Ask Fréscopa');
  minimize.addEventListener('click', closePanel);

  const mount = document.createElement('div');
  mount.id = 'brand-concierge-mount';

  panel.append(minimize, mount);
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePanel();
  });
  document.body.append(panel);

  mountConcierge(mount);
}

/** Opens the Brand Concierge side panel; the chat is bootstrapped on first open and kept after. */
export async function openPanel() {
  if (!panel) await createPanel();
  if (panel.open) return;
  // Non-modal so shoppers can keep browsing while chatting, like the reference implementation.
  panel.show();
  setExpanded(true);
  panel.querySelector('textarea, input')?.focus();
}

export function togglePanel() {
  if (panel?.open) {
    closePanel();
    return Promise.resolve();
  }
  return openPanel();
}
