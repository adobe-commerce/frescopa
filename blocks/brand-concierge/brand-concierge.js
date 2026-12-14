import { loadScript } from '../../scripts/aem.js';

const ALLOY_SRC = 'https://cdn1.adoberesources.net/alloy/2.35.1/alloy.min.js';
const CONCIERGE_MAIN_SRC = 'https://experience.adobe.net/solutions/experience-platform-brand-concierge-web-agent/static-assets/main.js';
const ALLOY_INSTANCE = 'alloy';
/** Downloaded as-is from the Brand Concierge UI; it sets `window.styleConfiguration`. */
const STYLE_CONFIG_SRC = new URL('./styleConfigurations.js', import.meta.url).href;

/**
 * The Web SDK bundle only attaches `window.alloy` after it reads `window.__alloyNS`
 * and upgrades each name’s pre-created queue (`window.alloy.q`). Without this stub
 * running *before* alloy.js loads, `window.alloy` stays undefined.
 * @see https://experienceleague.adobe.com/docs/experience-platform/edge/fundamentals/installing-the-sdk.html
 */
function ensureAlloyQueue() {
  if (
    window.__alloyNS?.includes(ALLOY_INSTANCE)
    && typeof window[ALLOY_INSTANCE] === 'function'
    && Array.isArray(window[ALLOY_INSTANCE].q)
  ) {
    return;
  }
  window.__alloyNS = [ALLOY_INSTANCE];
  window[ALLOY_INSTANCE] = function alloyQueue() {
    const args = Array.from(arguments);
    return new Promise((resolve, reject) => {
      window[ALLOY_INSTANCE].q.push([resolve, reject, args]);
    });
  };
  window[ALLOY_INSTANCE].q = [];
}

const SESSION_COOKIE = /^kndctr_.*_AdobeOrg_bc_session_id$/;
const SESSION_KEY = 'brand-concierge:session';
// The agent saves each conversation under this key, by session id.
const TRANSCRIPT_KEY_PREFIX = 'bc_chat_transcript_';
const SESSION_MAX_AGE = 30 * 60;

/**
 * The Web SDK issues a new Brand Concierge session id on every page load, and the web agent
 * only restores the conversation saved under the current id, so each page started empty.
 * Putting back the id this tab used before keeps the conversation across pages.
 */
function keepSessionAcrossPages() {
  const cookie = document.cookie.split('; ').find((c) => SESSION_COOKIE.test(c.split('=')[0]));
  if (!cookie) return;
  const [name, current] = cookie.split('=');
  try {
    const previous = sessionStorage.getItem(SESSION_KEY);
    if (previous && previous !== current && localStorage.getItem(`${TRANSCRIPT_KEY_PREFIX}${previous}`)) {
      document.cookie = `${name}=${previous}; path=/; max-age=${SESSION_MAX_AGE}; SameSite=Lax`;
    } else {
      sessionStorage.setItem(SESSION_KEY, current);
    }
  } catch (e) {
    // Without storage the conversation simply starts over on each page.
  }
}

function getAlloyInitPromise() {
  if (!window.frescopaAlloyInitPromise) {
    window.frescopaAlloyInitPromise = (async () => {
      ensureAlloyQueue();
      await loadScript(ALLOY_SRC);
      const { alloy } = window;
      if (typeof alloy !== 'function') {
        throw new Error('Adobe Experience Platform Web SDK (alloy) failed to load.');
      }
      alloy('configure', {
        defaultConsent: 'in',
        edgeDomain: 'edge.adobedc.net',
        edgeBasePath: 'ee',
        datastreamId: 'e2729b7e-73d6-460f-af4c-0d9193b4c161',
        orgId: '20BC21DB696622C60A495EE0@AdobeOrg',
        debugEnabled: true,
        idMigrationEnabled: false,
        thirdPartyCookiesEnabled: false,
        prehidingStyle: '.personalization-container { opacity: 0 !important }',
        conversation: {
          region: 'va7',
        },
      });
      // Wait for the new session id so the previous one can be put back before the agent starts.
      await alloy('sendEvent', {}).catch(() => {});
      keepSessionAcrossPages();
    })();
  }
  return window.frescopaAlloyInitPromise;
}

/**
 * The agent's product links use the Commerce host, a different origin than this storefront,
 * which would lose the saved conversation. Product pages use the same path here.
 */
function toStorefrontUrl(url) {
  try {
    const { pathname, search, hash } = new URL(url, window.location.href);
    if (pathname.startsWith('/products/')) return `${window.location.origin}${pathname}${search}${hash}`;
  } catch (e) {
    // Not a valid URL: leave it for the browser to handle.
  }
  return url;
}

/**
 * The web agent opens product cards with `window.open(url, '_blank')`. Like the shopping
 * assistant, open them in the same window: while a click inside the chat is being handled,
 * such calls navigate the current window instead.
 */
function openProductCardsInSameWindow(mount) {
  if (!window.frescopaNativeOpen) {
    window.frescopaNativeOpen = window.open;
    window.open = function open(url, target, ...rest) {
      if (window.frescopaConciergeClicking && target === '_blank' && url) {
        window.location.assign(toStorefrontUrl(url));
        return null;
      }
      return window.frescopaNativeOpen.call(window, url, target, ...rest);
    };
  }
  const mark = () => {
    window.frescopaConciergeClicking = true;
    setTimeout(() => { window.frescopaConciergeClicking = false; });
  };
  mount.addEventListener('click', mark, true);
  mount.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') mark();
  }, true);
}

/**
 * Loads alloy, the style config and the web agent, then renders Brand Concierge into `mount`.
 * The web agent supports one instance per page, so later calls reuse the first bootstrap.
 * @param {HTMLElement} mount Element with id `brand-concierge-mount`.
 * @param {{ theme?: Object, input?: Object }} [overrides] Merged over the downloaded style
 *   config, so one layout (e.g. the side panel) can differ without editing that file.
 */
export function mountConcierge(mount, { theme = {}, input = {} } = {}) {
  openProductCardsInSameWindow(mount);
  if (!window.frescopaConciergeBootstrap) {
    window.frescopaConciergeBootstrap = (async () => {
      await Promise.all([
        getAlloyInitPromise(),
        loadScript(STYLE_CONFIG_SRC),
        loadScript(CONCIERGE_MAIN_SRC),
      ]);
      const baseConfig = window.styleConfiguration;
      if (!baseConfig) {
        throw new Error(`Brand Concierge style configuration missing (${STYLE_CONFIG_SRC}).`);
      }
      if (typeof window.adobe?.concierge?.bootstrap !== 'function') {
        throw new Error('Brand Concierge web agent (main.js) failed to load.');
      }
      const stylingConfigurations = {
        ...baseConfig,
        theme: { ...baseConfig.theme, ...theme },
        behavior: {
          ...baseConfig.behavior,
          input: { ...baseConfig.behavior?.input, ...input },
          // Saves the conversation in the browser so it survives page changes.
          chatTranscript: { enabled: true, ...baseConfig.behavior?.chatTranscript },
        },
      };
      await window.adobe.concierge.bootstrap({
        instanceName: ALLOY_INSTANCE,
        stylingConfigurations,
        selector: `#${mount.id}`,
        analytics: { tenantId: 'adobeshowcase' },
        stickySession: false,
      });
    })().catch((err) => {
      window.frescopaConciergeBootstrap = null;
      // eslint-disable-next-line no-console
      console.error('Brand Concierge failed to initialize.', err);
    });
  }
  return window.frescopaConciergeBootstrap;
}

export default async function decorate(block) {
  const logoLink = document.createElement('a');
  logoLink.href = '/';
  logoLink.setAttribute('aria-label', 'Frescopa Commerce home');
  logoLink.className = 'brand-concierge-logo-link';

  const logo = document.createElement('img');
  logo.className = 'frescopa-logo';
  logo.src = '/icons/frescopa_logo.svg';
  logo.alt = 'Frescopa Commerce';
  logoLink.append(logo);

  const mount = document.createElement('div');
  mount.id = 'brand-concierge-mount';

  block.replaceChildren(logoLink, mount);

  await mountConcierge(mount);
}
