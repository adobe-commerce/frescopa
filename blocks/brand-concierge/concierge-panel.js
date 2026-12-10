import { loadCSS } from '../../scripts/aem.js';
import { mountConcierge } from './brand-concierge.js';

let panel;

/**
 * Quieter, KrisShop-like look for the narrow panel: left-aligned compact welcome,
 * outlined suggestions in site colours, composer pinned to the bottom. Sizes are in px
 * because the site root font-size is 62.5% (1rem = 10px).
 */
const PANEL_OVERRIDES = {
  input: { alignPageBottom: true },
  theme: {
    '--welcome-padding': '4px 20px 16px',
    '--welcome-heading-size-desktop': '18px',
    '--welcome-heading-size-mobile': '18px',
    '--welcome-heading-weight': '500',
    '--welcome-heading-text-align': 'left',
    '--welcome-heading-text-color': '#58181D',
    '--welcome-subheading-size-desktop': '13px',
    '--welcome-subheading-size-mobile': '13px',
    '--welcome-subheading-text-align': 'left',
    '--welcome-subheading-text-color': '#454545',
    '--prompt-pill-background': '#ffffff',
    '--prompt-pill-border-color': '#e0e0e0',
    '--prompt-pill-text-color': '#2b2b2b',
    '--prompt-suggestion-button-background': '#ffffff',
    '--prompt-suggestion-button-background-hover': '#F4E9DC',
    '--prompt-suggestion-button-text-color': '#2b2b2b',
    '--prompt-suggestion-button-font-size': '13px',
    '--prompt-suggestions-container-gap': '8px',
    '--message-concierge-background': '#ffffff',
    '--input-font-size': '14px',
    '--input-height': '44px',
    '--input-height-mobile': '44px',
    '--input-outline-color': '#d9d9d9',
    '--input-focus-outline-color': '#A33532',
    '--input-box-shadow': 'none',
    '--color-button-submit': '#A33532',
    '--color-button-submit-hover': '#58181D',
    '--message-user-background': '#A33532',
    '--message-padding': '10px 14px',
    '--message-border-radius': '12px',
    '--privacy-notice-padding': '12px',
    '--privacy-notice-title-font-size': '13px',
    '--privacy-notice-text-font-size': '12px',
    '--citations-desktop-button-font-size': '13px',
    '--feedback-icon-btn-background': 'transparent',
    '--feedback-icon-btn-size-desktop': '32px',
    '--feedback-container-gap': '4px',
  },
};

function setExpanded(expanded) {
  document.querySelectorAll('[aria-controls="brand-concierge-panel"]').forEach((trigger) => {
    trigger.setAttribute('aria-expanded', String(expanded));
  });
  document.dispatchEvent(new CustomEvent('brand-concierge:toggle', { detail: { open: expanded } }));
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

  const header = document.createElement('div');
  header.className = 'brand-concierge-panel-header';

  const minimize = document.createElement('button');
  minimize.type = 'button';
  minimize.className = 'brand-concierge-panel-minimize';
  minimize.setAttribute('aria-label', 'Minimize Ask Fréscopa');
  minimize.addEventListener('click', closePanel);
  header.append(minimize);

  const mount = document.createElement('div');
  mount.id = 'brand-concierge-mount';

  panel.append(header, mount);
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePanel();
  });
  document.body.append(panel);

  mountConcierge(mount, PANEL_OVERRIDES);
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
