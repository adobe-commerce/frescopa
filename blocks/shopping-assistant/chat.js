import formatMarkdown from './markdown.js';
import renderProductCard from './product-card.js';
import renderGooglePay, { expirePaymentCard } from './payment.js';
import signInWithPopup, { signInIfSignedInOnSite } from './auth.js';
import {
  endSignInIfSignedOutOfSite, extractCartId, isCartItemChange, isOrderPlaced,
  rememberCartFromToolCalls, sendChatMessage,
} from './api.js';

const STORAGE_KEY = 'shopping-assistant:conversation';
const MAX_MESSAGES = 50;
const MAX_HISTORY = 10;

const SUGGESTIONS = [
  'Show me medium roast coffees',
  'Find a coffee machine for espresso',
  'What teas do you have?',
  'What is in my cart?',
];

function loadState() {
  try {
    const state = JSON.parse(sessionStorage.getItem(STORAGE_KEY));
    if (Array.isArray(state?.messages) && Array.isArray(state?.history)) return state;
  } catch (e) {
    // Corrupt or unavailable storage starts a fresh conversation.
  }
  return { messages: [], history: [] };
}

function saveState(state) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({
      messages: state.messages.slice(-MAX_MESSAGES),
      history: state.history.slice(-MAX_HISTORY),
    }));
  } catch (e) {
    // Storage full or disabled: the conversation still works for this page.
  }
}

/**
 * Updates the mini cart and cart count in place after the agent changed the cart (the cart
 * id it created was already stored in the cart cookie), so the page does not reload.
 */
async function refreshMiniCart() {
  try {
    const { refreshCart } = await import('@dropins/storefront-cart/api.js');
    await refreshCart();
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('Shopping assistant: could not refresh the cart', e);
  }
}

/**
 * Reloads the page after a payment: the paid cart no longer exists and the cart code cannot
 * show an emptied cart in place. The panel reopens and the conversation is restored from
 * sessionStorage.
 */
function reloadToRefreshCart() {
  setTimeout(() => window.location.reload(), 1000);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Renders the shopping assistant chat into `container`.
 * @param {HTMLElement} container
 * @param {{ headerActions?: HTMLElement[] }} [options] Extra buttons for the header (e.g. close).
 * @returns {{ focus: () => void }}
 */
export default function createChat(container, { headerActions = [] } = {}) {
  const state = loadState();
  let busy = false;

  const root = el('div', 'shopping-assistant-chat');

  const header = el('div', 'sa-header');
  const logo = el('img', 'sa-logo');
  logo.src = '/icons/frescopa-beans.svg';
  logo.alt = '';
  const titles = el('div', 'sa-titles');
  titles.append(el('h2', 'sa-title', 'Frescopa Assistant'), el('p', 'sa-subtitle', 'Ask about coffee, tea and machines.'));
  const actions = el('div', 'sa-actions');
  const reset = el('button', 'sa-icon-button sa-reset');
  reset.type = 'button';
  reset.setAttribute('aria-label', 'Delete conversation and start over');
  reset.title = 'Delete conversation';
  actions.append(reset, ...headerActions);
  header.append(logo, titles, actions);

  const log = el('div', 'sa-messages');
  log.setAttribute('role', 'log');
  log.setAttribute('aria-live', 'polite');

  const form = el('form', 'sa-composer');
  const input = el('input', 'sa-input');
  input.type = 'text';
  input.name = 'message';
  input.autocomplete = 'off';
  input.placeholder = 'Ask about coffee, tea or machines';
  input.setAttribute('aria-label', 'Message');
  const send = el('button', 'sa-send');
  send.type = 'submit';
  send.setAttribute('aria-label', 'Send message');
  form.append(input, send);

  const disclaimer = el('p', 'sa-disclaimer', 'AI responses may be inaccurate. Check product details before buying.');

  root.append(header, log, form, disclaimer);
  container.replaceChildren(root);

  const updateComposer = () => {
    send.disabled = busy || !input.value.trim();
    input.disabled = busy;
    root.classList.toggle('is-busy', busy);
  };

  const scrollToEnd = () => { log.scrollTop = log.scrollHeight; };

  // eslint-disable-next-line no-use-before-define
  const addToCart = (sku, picked) => ask(
    `Add this SKU to cart: ${sku}${picked.text ? ` with options: ${picked.text}` : ''}`,
    picked.values.length ? ` |  Selected values: ${picked.values.join(', ')}` : '',
  );

  function renderMessage({
    role, text, products = [], error = false,
  }) {
    const message = el('div', `sa-message sa-message--${role}${error ? ' sa-message--error' : ''}`);
    const bubble = el('div', 'sa-bubble');
    if (role === 'assistant' && !error) bubble.innerHTML = formatMarkdown(text);
    else bubble.textContent = text;
    message.append(bubble);
    if (products.length) {
      const list = el('div', 'sa-products');
      list.setAttribute('aria-label', 'Suggested products');
      products.forEach((product) => list.append(renderProductCard(product, addToCart)));
      message.append(list);
    }
    log.append(message);
  }

  /** Greeting shown as the assistant's first chat message; it is not stored in the conversation. */
  function renderWelcome() {
    const welcome = el('div', 'sa-message sa-message--assistant sa-welcome');
    const bubble = el('div', 'sa-bubble');
    bubble.append(
      el('p', '', 'Hi! How can I help you shop today?'),
      el('p', '', 'Search by taste, roast or brewing method, compare products, or manage your cart.'),
    );
    welcome.append(bubble);
    const list = el('div', 'sa-suggestions');
    SUGGESTIONS.forEach((suggestion) => {
      const btn = el('button', 'sa-suggestion', suggestion);
      btn.type = 'button';
      // eslint-disable-next-line no-use-before-define
      btn.addEventListener('click', () => ask(suggestion));
      list.append(btn);
    });
    welcome.append(list);
    log.append(welcome);
  }

  function renderAll() {
    log.replaceChildren();
    if (!state.messages.length) renderWelcome();
    state.messages.forEach(renderMessage);
    scrollToEnd();
  }

  function push(message) {
    log.querySelector('.sa-welcome')?.remove();
    state.messages.push(message);
    saveState(state);
    renderMessage(message);
    scrollToEnd();
  }

  /** Reports the payment outcome in the chat and records it so the agent knows what happened. */
  function reportPayment({ text, error = false, paid = false }) {
    push({ role: 'assistant', text, error });
    state.history.push(['[Google Pay payment submitted]', text]);
    saveState(state);
    if (paid) reloadToRefreshCart();
  }

  /** Not saved with the conversation: a reload must never bring back a pay button. */
  function showPaymentWidget(widget) {
    if (widget?.type !== 'google_pay' || !widget.cart_id) return;
    log.querySelectorAll('.sa-pay').forEach((previous) => previous.remove());
    const card = renderGooglePay(widget.cart_id, reportPayment);
    log.append(card);
    // The card grows once the total and the Google Pay button arrive; keep it in view.
    new ResizeObserver(scrollToEnd).observe(card);
    scrollToEnd();
  }

  /** A pay card shows the total at the time it was made, so it must not outlive a change. */
  const expirePayCards = () => log.querySelectorAll('.sa-pay').forEach(expirePaymentCard);

  // --- Sign-in -------------------------------------------------------------------------
  let signInBusy = false;
  // The request that needed sign-in, sent again once the shopper has signed in.
  let pendingAfterSignIn = null;

  /** Not saved with the conversation: it only matters while the request is waiting. */
  function showSignInPrompt() {
    log.querySelectorAll('.sa-signin-prompt').forEach((previous) => previous.remove());
    const card = el('div', 'sa-signin-prompt');
    const buttons = el('div', 'sa-signin-prompt-actions');
    const signInButton = el('button', 'sa-signin-prompt-button', 'Sign in');
    signInButton.type = 'button';
    // eslint-disable-next-line no-use-before-define
    signInButton.addEventListener('click', () => handleSignIn());
    const signUpButton = el('button', 'sa-signin-prompt-button sa-signin-prompt-button-secondary', 'Create an account');
    signUpButton.type = 'button';
    // eslint-disable-next-line no-use-before-define
    signUpButton.addEventListener('click', () => handleSignIn({ signUp: true }));
    buttons.append(signInButton, signUpButton);
    card.append(el('p', '', 'To do that I need you to sign in or create an account first.'), buttons);
    log.append(card);
    scrollToEnd();
  }

  async function handleSignIn({ signUp = false } = {}) {
    if (signInBusy) return;
    signInBusy = true;
    try {
      const ok = await signInWithPopup({ signUp });
      if (!ok) {
        push({ role: 'assistant', text: 'Sign-in was not completed. Ask me again whenever you want to sign in or create an account.' });
        return;
      }
      log.querySelectorAll('.sa-signin-prompt').forEach((previous) => previous.remove());
      // The sign-in page ran on this site, so the shopper is signed in here too. Let the
      // header and the cart drop-in pick that up without a reload.
      import('@dropins/tools/event-bus.js')
        .then(({ events }) => events.emit('authenticated', true))
        .catch(() => {});
      push({ role: 'assistant', text: signUp ? 'Your account is ready and you are signed in. How can I help?' : 'You are signed in. How can I help?' });
      const pending = pendingAfterSignIn;
      pendingAfterSignIn = null;
      signInBusy = false;
      // eslint-disable-next-line no-use-before-define
      if (pending) ask(pending.text, pending.suffix, { repeat: pending.repeat !== false });
    } catch (err) {
      push({ role: 'assistant', text: err.message || 'Sign-in failed.', error: true });
    } finally {
      signInBusy = false;
    }
  }

  /** True when a tool answered that the shopper has to sign in first. */
  const needsSignIn = (toolCalls) => toolCalls.some((call) => /identity_required/.test(
    String(call.observation_full ?? call.observation ?? ''),
  ));

  /**
   * The agent also asks to sign in in plain words, without calling a tool (for example at the
   * start of checkout), pointing at the "Login button" of the server's own page.
   */
  const asksToSignIn = (answer) => /login button|authentication panel/i.test(answer);

  // The shopper can also edit the cart on the page itself while a pay card is open.
  import('@dropins/tools/event-bus.js')
    .then(({ events }) => events.on('cart/updated', expirePayCards))
    .catch(() => {
      // Without the event bus the card still expires when the conversation moves on.
    });

  async function ask(text, backendSuffix = '', { repeat = false } = {}) {
    const message = text.trim();
    if (!message || busy) return;
    busy = true;
    updateComposer();
    expirePayCards();
    // A resent request is not shown twice: the first copy is already in the conversation.
    if (!repeat) push({ role: 'user', text: message });

    const typing = el('div', 'sa-message sa-message--assistant sa-typing');
    typing.setAttribute('aria-label', 'Assistant is typing');
    typing.append(el('span'), el('span'), el('span'));
    log.append(typing);
    scrollToEnd();

    try {
      // Keep the server's sign-in in step with the site: end it after a sign-out on the site
      // (its tokens are revoked), and start it when the shopper is already signed in on the site.
      await endSignInIfSignedOutOfSite();
      await signInIfSignedInOnSite();
      const reply = await sendChatMessage(`${message}${backendSuffix}`, state.history);
      const { text: answer } = extractCartId(reply.response);
      if (isCartItemChange(reply.toolCalls)) rememberCartFromToolCalls(reply.toolCalls);
      typing.remove();
      push({ role: 'assistant', text: answer, products: reply.products });
      state.history.push([message, answer]);
      saveState(state);
      showPaymentWidget(reply.paymentWidget);
      if (needsSignIn(reply.toolCalls)) {
        pendingAfterSignIn = { text: message, suffix: backendSuffix };
        showSignInPrompt();
      } else if (asksToSignIn(answer)) {
        // The agent waits for the shopper to say they are signed in, so tell it.
        pendingAfterSignIn = { text: 'I have signed in.', suffix: '', repeat: false };
        showSignInPrompt();
      }
      // Only item changes refresh the mini cart. Email, shipping, billing and payment steps do
      // not, and a placed order empties the cart, which needs a reload to show.
      if (isOrderPlaced(reply.toolCalls) && !reply.paymentWidget) reloadToRefreshCart();
      else if (isCartItemChange(reply.toolCalls)) refreshMiniCart();
    } catch (err) {
      typing.remove();
      const timedOut = err.name === 'TimeoutError';
      push({
        role: 'assistant',
        text: timedOut
          ? 'The assistant is taking too long to answer. It may still have completed your last request, so please check your cart before trying again.'
          : 'Sorry, I could not reach the shopping assistant. Please try again.',
        error: true,
      });
      // eslint-disable-next-line no-console
      console.error('Shopping assistant request failed', err);
      // The server may have changed the cart before it stopped answering.
      if (timedOut) refreshMiniCart();
    } finally {
      busy = false;
      updateComposer();
      input.focus();
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value;
    input.value = '';
    ask(text);
  });
  input.addEventListener('input', updateComposer);
  reset.addEventListener('click', () => {
    if (busy) return;
    state.messages = [];
    state.history = [];
    saveState(state);
    renderAll();
    input.focus();
  });

  renderAll();
  updateComposer();
  return { focus: () => input.focus(), scrollToEnd };
}
