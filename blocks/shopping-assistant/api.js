import { getCookie } from '../../scripts/configs.js';

/** Same minimal-chat-with-mcp-client deployment the Shopping Buddy extension uses. */
const ENDPOINT = window.location.hostname === 'localhost'
  ? 'http://localhost:7860'
  : 'https://minimal-chat-with-mcp-client-public.ethos510-prod-va6.ethos.adobe.net';
const CART_COOKIE = 'DROPIN__CART__CART-ID';
const USER_TOKEN_COOKIE = 'auth_dropin_user_token';
const SIGNED_IN_FLAG = 'shopping-assistant:signed-in';
const SESSION_KEY = 'shopping-assistant:session';
const CART_ID_TAG = /<CART_ID>(.*?)<\/CART_ID>/g;

/**
 * The backend agent reads the cart and shopper context from the message text,
 * so the message is wrapped exactly like the extension does.
 */
function buildBackendMessage(message) {
  let text = `Message: ${message}`;
  const cartId = getCookie(CART_COOKIE);
  if (cartId) text += ` |  Cart ID (only use if needed): ${cartId}`;
  const userToken = getCookie(USER_TOKEN_COOKIE);
  text += userToken
    ? ` |  UserToken (only use if needed): ${userToken}`
    : ' |  UserToken (only use if needed) is empty';
  return text;
}

/** Persists a cart created by the agent with the same cookie the cart drop-in reads. */
function storeCartId(cartId) {
  const expires = new Date();
  expires.setDate(expires.getDate() + 30);
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${CART_COOKIE}=${encodeURIComponent(cartId)}; expires=${expires.toUTCString()}; path=/; SameSite=Lax${secure}`;
}

/** Strips `<CART_ID>` control tags from the reply, storing the last cart id found. */
export function extractCartId(text = '') {
  const matches = [...text.matchAll(CART_ID_TAG)];
  const cartId = matches.at(-1)?.[1]?.trim();
  if (cartId) storeCartId(cartId);
  return { text: text.replace(CART_ID_TAG, '').trim(), cartId };
}

/**
 * Stores the cart id from the agent's cart tool results. The model does not always add the
 * `<CART_ID>` tag, but the tool result always carries the id.
 */
export function rememberCartFromToolCalls(toolCalls = []) {
  const current = getCookie(CART_COOKIE);
  [...toolCalls].reverse().some((call) => {
    try {
      const raw = call.observation_full ?? call.observation;
      const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const cartId = data?.cartId || data?.cart?.id;
      if (cartId && cartId !== current) storeCartId(cartId);
      return Boolean(cartId);
    } catch (e) {
      // Truncated or non-JSON observation: nothing to read here.
      return false;
    }
  });
}

const CART_ITEM_TOOLS = ['add_to_cart', 'remove_from_cart', 'update_cart_items', 'merge_guest_cart'];

const calledTools = (toolCalls) => toolCalls.map(({ tool_name: name = '' }) => name.toLowerCase());

/**
 * True when the agent added, removed or updated cart items. Shipping, billing, email and
 * payment steps do not change what is in the cart, so they are deliberately not listed.
 */
export function isCartItemChange(toolCalls = []) {
  return calledTools(toolCalls).some((tool) => CART_ITEM_TOOLS.includes(tool));
}

/** True when the agent placed an order, which empties the cart. */
export function isOrderPlaced(toolCalls = []) {
  return calledTools(toolCalls).includes('place_order');
}

let memorySessionId;

/**
 * Random id that tells the server which visitor a request belongs to, so sign-in and carts are
 * not shared between visitors. Kept in localStorage like the site's own cookies, so every tab of
 * the browser is the same visitor.
 */
function getSessionId() {
  try {
    let id = localStorage.getItem(SESSION_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(SESSION_KEY, id);
    }
    return id;
  } catch (e) {
    // Without storage the id only lasts for this page, which still separates visitors.
    memorySessionId = memorySessionId || crypto.randomUUID();
    return memorySessionId;
  }
}

const CHAT_TIMEOUT_MS = 120000;
const PAYMENT_REQUEST_TIMEOUT_MS = 60000;
const PAYMENT_COMPLETE_TIMEOUT_MS = 90000;

/** Sends JSON and gives up after `timeoutMs`, so a hung server cannot freeze the chat. */
async function postJson(path, body, timeoutMs, method = 'POST') {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(`${ENDPOINT}${path}?session=${getSessionId()}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await resp.json().catch(() => ({}));
    return { resp, data };
  } catch (err) {
    if (!controller.signal.aborted) throw err;
    const timeout = new Error('The shopping assistant server took too long to answer.');
    timeout.name = 'TimeoutError';
    throw timeout;
  } finally {
    clearTimeout(timer);
  }
}

const CART_ACCESS_ERROR = /cannot perform operations on cart/i;

/** Forgets the stored cart id, so the agent starts a new cart for whoever is chatting now. */
function clearCartId() {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${CART_COOKIE}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; SameSite=Lax${secure}`;
}

async function postChat(message, history) {
  const { resp, data } = await postJson(
    '/api/chat',
    { message: buildBackendMessage(message), history },
    CHAT_TIMEOUT_MS,
  );
  if (!resp.ok || !data.success) {
    throw new Error(data.error || `Shopping assistant request failed (${resp.status})`);
  }
  return {
    response: data.response || '',
    products: Array.isArray(data.products) ? data.products : [],
    toolCalls: Array.isArray(data.tool_calls) ? data.tool_calls : [],
    // Set when the shopper chose Google Pay, e.g. { type: 'google_pay', cart_id: '...' }.
    paymentWidget: data.payment_widget || null,
  };
}

/**
 * @param {string} message Shopper text (or an "Add this SKU to cart" instruction).
 * @param {Array<[string, string]>} history Previous [user, assistant] pairs.
 * @returns {Promise<{response: string, products: Array, toolCalls: Array, paymentWidget: ?Object}>}
 *   Rejects with a `TimeoutError` when the server does not answer in time; the request may
 *   still have been carried out (for example an add to cart).
 */
export async function sendChatMessage(message, history) {
  const reply = await postChat(message, history);
  // The cart id kept in the cookie can belong to another shopper (for example a customer cart
  // left over from an earlier sign-in), which Commerce refuses. Retry once with a new cart.
  const failed = CART_ACCESS_ERROR.test(JSON.stringify([reply.response, reply.toolCalls]));
  if (failed && getCookie(CART_COOKIE)) {
    clearCartId();
    return postChat(message, history);
  }
  return reply;
}

/**
 * @param {boolean} chargeMayHaveHappened When the request never got a clear answer (timeout or
 *   dropped connection) the charge may have gone through, so the shopper must check orders
 *   before retrying instead of being told to try again.
 */
async function postPayment(path, body, timeoutMs, chargeMayHaveHappened) {
  let result;
  try {
    result = await postJson(path, body, timeoutMs);
  } catch (err) {
    const error = new Error(err.name === 'TimeoutError'
      ? 'The payment server took too long to answer.'
      : 'Could not reach the payment server.');
    error.outcomeUnknown = chargeMayHaveHappened;
    throw error;
  }
  const { resp, data } = result;
  if (resp.status === 404) {
    throw new Error('Google Pay is not available on the shopping assistant server.');
  }
  if (!resp.ok || !data.success) {
    const error = new Error(data.error || 'Payment request failed');
    // The charge may have gone through; the shopper must check orders before retrying.
    error.outcomeUnknown = Boolean(data.outcome_unknown);
    throw error;
  }
  return data;
}

/** Google Pay PaymentDataRequest pieces (config and the cart total) for a cart. */
export async function requestGooglePay(cartId) {
  const data = await postPayment(
    '/api/payments/google-pay/request',
    { cart_id: cartId },
    PAYMENT_REQUEST_TIMEOUT_MS,
    false,
  );
  return data.payment_request;
}

/** Settles the cart with the Google Pay token and places the order. */
export function completeGooglePay(cartId, paymentMethodData, email) {
  return postPayment(
    '/api/payments/google-pay/complete',
    { cart_id: cartId, payment_method_data: paymentMethodData, email: email || null },
    PAYMENT_COMPLETE_TIMEOUT_MS,
    true,
  );
}

const AUTH_TIMEOUT_MS = 20000;

/**
 * Sign-in state of the assistant server. `available` is false when the server has no sign-in
 * routes (or cannot be reached), in which case the sign-in controls stay hidden.
 * @returns {Promise<{available: boolean, configured?: boolean, authenticated?: boolean}>}
 */
export async function getAuthStatus() {
  try {
    const { resp, data } = await postJson('/api/auth/status', null, AUTH_TIMEOUT_MS, 'GET');
    if (!resp.ok) return { available: false };
    return {
      available: true,
      configured: data.configured !== false,
      authenticated: Boolean(data.authenticated),
    };
  } catch (err) {
    return { available: false };
  }
}

/**
 * Starts the OAuth sign-in on the server and returns the page to open in the popup. The client
 * id and secret live in the server's settings, so nothing secret is ever sent from the page.
 * @returns {Promise<string>} The authorize URL.
 */
export async function startLogin() {
  const { resp, data } = await postJson('/api/auth/login', { client_id: '', client_secret: '' }, AUTH_TIMEOUT_MS);
  if (resp.status === 404) {
    throw new Error('Sign-in is not available on the shopping assistant server.');
  }
  if (!resp.ok || !data.success || !data.authorize_url) {
    throw new Error(data.error || 'Could not start the sign-in.');
  }
  return data.authorize_url;
}

/** Ends the server's sign-in. The shopper's own session on the site is not touched. */
export async function logout() {
  sessionStorage.removeItem(SIGNED_IN_FLAG);
  const { resp } = await postJson('/api/auth/logout', {}, AUTH_TIMEOUT_MS);
  if (!resp.ok) throw new Error('Could not sign out.');
}

/** The site's customer token, present while the shopper is signed in on the site. */
export function getSiteToken() {
  return getCookie(USER_TOKEN_COOKIE);
}

/**
 * Remembers that this tab signed the shopper in through the assistant and that the same shopper
 * is signed in on the site, so a later sign-out from the site can be detected. Nothing is kept
 * when the site session is not visible here (for example a sign-in page on another host).
 */
export function rememberSignIn() {
  if (getCookie(USER_TOKEN_COOKIE)) sessionStorage.setItem(SIGNED_IN_FLAG, 'true');
}

/**
 * Ends the server's sign-in when the shopper signed in through this tab's assistant and has since
 * signed out of the site. Only a sign-in made from this tab is ended, because the server keeps a
 * single sign-in shared by every visitor.
 */
export async function endSignInIfSignedOutOfSite() {
  if (sessionStorage.getItem(SIGNED_IN_FLAG) !== 'true' || getCookie(USER_TOKEN_COOKIE)) return;
  try {
    await logout();
  } catch (err) {
    // The next message is sent anyway; the server answers as before.
  }
}
