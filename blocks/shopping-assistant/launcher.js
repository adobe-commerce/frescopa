import { loadCSS } from '../../scripts/aem.js';

const CHAT_ICON = '<svg class="sa-launcher-icon sa-launcher-icon--chat" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-6.5L8 21v-3.5H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z"/></svg>';
const CLOSE_ICON = '<svg class="sa-launcher-icon sa-launcher-icon--close" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const CART_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2.2l2.2 10.5h9.4l2-7.5H6.4"/><circle cx="9.5" cy="19" r="1.2"/><circle cx="16.5" cy="19" r="1.2"/></svg>';
const SPARKLE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5c.6 4.6 2.4 6.4 7 7-4.6.6-6.4 2.4-7 7-.6-4.6-2.4-6.4-7-7 4.6-.6 6.4-2.4 7-7z"/></svg>';

function wasOpen(key) {
  try {
    return sessionStorage.getItem(key) === 'true';
  } catch (e) {
    return false;
  }
}

function createOption(tag, className, icon, title, description) {
  const option = document.createElement(tag);
  option.className = `sa-launcher-option ${className}`;
  option.innerHTML = `<span class="sa-launcher-option-icon">${icon}</span>
    <span class="sa-launcher-option-text">
      <span class="sa-launcher-option-title">${title}</span>
      <span class="sa-launcher-option-description">${description}</span>
    </span>`;
  return option;
}

/**
 * Adds the "Need help?" pill (bottom right). It opens a small menu with the Frescopa Assistant,
 * which opens the shopping assistant panel, and Ask Frescopa, which opens the Brand Concierge
 * panel. Each chat is only loaded when it is chosen, or when it was open on the previous
 * page.
 */
export default async function initLauncher() {
  if (document.querySelector('.shopping-assistant-launcher')) return;
  await loadCSS(new URL('./shopping-assistant.css', import.meta.url).href);

  const menu = document.createElement('div');
  menu.id = 'shopping-assistant-menu';
  menu.className = 'sa-launcher-menu';
  menu.hidden = true;

  const assistant = createOption(
    'button',
    'sa-launcher-option--assistant',
    CART_ICON,
    'Frescopa Assistant',
    '<em>See Commerce Shopper MCP tools in action.</em> Find products, manage your cart and track orders.',
  );
  assistant.type = 'button';
  const ask = createOption(
    'button',
    'sa-launcher-option--ask',
    SPARKLE_ICON,
    'Ask Frescopa',
    '<em>See Brand Concierge-Commerce skills in action.</em> Get coffee advice, gift ideas and answers about our brand.',
  );
  ask.type = 'button';
  menu.append(assistant, ask);

  const launcher = document.createElement('button');
  launcher.type = 'button';
  launcher.className = 'shopping-assistant-launcher';
  launcher.setAttribute('aria-haspopup', 'true');
  launcher.setAttribute('aria-controls', menu.id);
  launcher.setAttribute('aria-expanded', 'false');
  launcher.innerHTML = `${CHAT_ICON}${CLOSE_ICON}<span class="sa-launcher-label">Need help?</span>`;
  const label = launcher.querySelector('.sa-launcher-label');

  // Which panel is open, if any: the pill closes it, so its label says so.
  let openKind = null;
  const setMenu = (open) => {
    menu.hidden = !open;
    launcher.setAttribute('aria-expanded', String(open));
  };

  const setOpenKind = (kind, open) => {
    if (open) openKind = kind;
    else if (openKind === kind) openKind = null;
    launcher.classList.toggle('is-assistant-open', !!openKind);
    label.textContent = openKind ? 'Close' : 'Need help?';
    if (openKind) setMenu(false);
  };
  document.addEventListener('shopping-assistant:toggle', ({ detail }) => setOpenKind('assistant', detail.open));
  document.addEventListener('brand-concierge:toggle', ({ detail }) => setOpenKind('concierge', detail.open));

  const loadPanel = (kind) => (kind === 'assistant'
    ? import('./assistant-panel.js')
    : import('../brand-concierge/concierge-panel.js'));

  // Only one panel is open at a time: choosing the other one closes the open one first.
  const openOnly = async (kind) => {
    setMenu(false);
    if (openKind && openKind !== kind) (await loadPanel(openKind)).togglePanel();
    (await loadPanel(kind)).openPanel();
  };

  launcher.addEventListener('click', async () => {
    if (openKind) {
      (await loadPanel(openKind)).togglePanel();
      return;
    }
    setMenu(menu.hidden);
  });

  assistant.addEventListener('click', () => openOnly('assistant'));
  ask.addEventListener('click', () => openOnly('concierge'));

  document.addEventListener('click', (e) => {
    if (!menu.hidden && !menu.contains(e.target) && !launcher.contains(e.target)) setMenu(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.hidden) {
      setMenu(false);
      launcher.focus();
    }
  });

  document.body.append(menu, launcher);

  if (wasOpen('shopping-assistant:open')) {
    (await loadPanel('assistant')).openPanel();
  } else if (wasOpen('brand-concierge:open')) {
    (await loadPanel('concierge')).openPanel();
  }
}
