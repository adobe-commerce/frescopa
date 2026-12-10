import { getAuthStatus, rememberSignIn, startLogin } from './api.js';

const POLL_MS = 1500;
const MAX_WAIT_MS = 5 * 60 * 1000;
// The sign-in page closes itself a moment after the server stores the login, so after the
// popup closes the status is checked a few more times before giving up.
const CHECKS_AFTER_CLOSE = 3;

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * Opens the site's sign-in page in a popup (the server starts the OAuth flow) and waits until
 * the server reports the shopper as signed in. Must be called from a click handler, otherwise
 * the browser blocks the popup.
 *
 * @returns {Promise<boolean>} True when the shopper signed in, false when they closed the popup
 *   or the wait timed out. Rejects with a readable message when sign-in could not start.
 */
export default async function signInWithPopup() {
  // Opened first, synchronously, so the click still counts as the user's action; the real
  // address is set once the server has answered.
  const popup = window.open('', 'frescopa-assistant-signin', 'popup,width=520,height=720');
  if (!popup) {
    throw new Error('Your browser blocked the sign-in window. Allow pop-ups for this site and try again.');
  }

  try {
    const status = await getAuthStatus();
    if (status.available && !status.configured) {
      throw new Error('Sign-in is not set up on the shopping assistant server yet.');
    }
    popup.location.href = await startLogin();
  } catch (err) {
    popup.close();
    throw err;
  }

  const started = Date.now();
  let checksAfterClose = 0;
  while (Date.now() - started < MAX_WAIT_MS) {
    // eslint-disable-next-line no-await-in-loop
    await sleep(POLL_MS);
    // eslint-disable-next-line no-await-in-loop
    const status = await getAuthStatus();
    if (status.authenticated) {
      if (!popup.closed) popup.close();
      rememberSignIn();
      return true;
    }
    if (popup.closed) {
      checksAfterClose += 1;
      if (checksAfterClose >= CHECKS_AFTER_CLOSE) return false;
    }
  }
  if (!popup.closed) popup.close();
  return false;
}
