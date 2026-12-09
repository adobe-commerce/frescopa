import { getCookie } from '../../scripts/configs.js';

/** Same minimal-chat-with-mcp-client deployment the Shopping Buddy extension uses. */
const ENDPOINT = 'https://minimal-chat-with-mcp-client-public.ethos510-prod-va6.ethos.adobe.net';
const CART_COOKIE = 'DROPIN__CART__CART-ID';
const USER_TOKEN_COOKIE = 'auth_dropin_user_token';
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

/**
 * @param {string} message Shopper text (or an "Add this SKU to cart" instruction).
 * @param {Array<[string, string]>} history Previous [user, assistant] pairs.
 * @returns {Promise<{response: string, products: Array, toolCalls: Array, paymentWidget: ?Object}>}
 */
export async function sendChatMessage(message, history, { signal } = {}) {
  const resp = await fetch(`${ENDPOINT}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: buildBackendMessage(message), history }),
    signal,
  });
  const data = await resp.json().catch(() => ({}));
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

async function postPayment(path, body) {
  const resp = await fetch(`${ENDPOINT}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await resp.json().catch(() => ({}));
  if (resp.status === 404) {
    throw new Error('Google Pay is not available on the shopping assistant server yet.');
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
  const data = await postPayment('/api/payments/google-pay/request', { cart_id: cartId });
  return data.payment_request;
}

/** Settles the cart with the Google Pay token and places the order. */
export function completeGooglePay(cartId, paymentMethodData, email) {
  return postPayment('/api/payments/google-pay/complete', {
    cart_id: cartId,
    payment_method_data: paymentMethodData,
    email: email || null,
  });
}
