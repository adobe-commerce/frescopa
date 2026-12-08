import { getConfigValue, getCookie } from '../../scripts/configs.js';

/** Same minimal-chat-with-mcp-client deployment the Shopping Buddy extension uses. */
const DEFAULT_ENDPOINT = 'https://minimal-chat-with-mcp-client-public.ethos510-prod-va6.ethos.adobe.net';
const CART_COOKIE = 'DROPIN__CART__CART-ID';
const USER_TOKEN_COOKIE = 'auth_dropin_user_token';
const CART_ID_TAG = /<CART_ID>(.*?)<\/CART_ID>/g;

export function getEndpoint() {
  try {
    return (getConfigValue('shopping-assistant-endpoint') || DEFAULT_ENDPOINT).replace(/\/$/, '');
  } catch (e) {
    return DEFAULT_ENDPOINT;
  }
}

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

/** True when the agent changed the cart or placed an order (read-only `get_cart` excluded). */
export function isCartModification(toolCalls = []) {
  return toolCalls.some(({ tool_name: name = '' }) => {
    const tool = name.toLowerCase();
    return (tool.includes('cart') && tool !== 'get_cart') || tool === 'place_order';
  });
}

/**
 * @param {string} message Shopper text (or an "Add this SKU to cart" instruction).
 * @param {Array<[string, string]>} history Previous [user, assistant] pairs.
 * @returns {Promise<{response: string, products: Array, toolCalls: Array}>}
 */
export async function sendChatMessage(message, history, { signal } = {}) {
  const resp = await fetch(`${getEndpoint()}/api/chat`, {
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
  };
}
