import {
  getAuthStatus, getSiteToken, rememberSignIn, startLogin,
} from './api.js';
import { SIGN_UP_PARAM } from '../../scripts/constants.js';

const POLL_MS = 1500;
const MAX_WAIT_MS = 5 * 60 * 1000;
// The sign-in page closes itself a moment after the server stores the login, so after the
// popup closes the status is checked a few more times before giving up.
const CHECKS_AFTER_CLOSE = 3;

const SILENT_POLL_MS = 500;
const SILENT_MAX_WAIT_MS = 12000;

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * Opens the site's sign-in page in a popup (the server starts the OAuth flow) and waits until
 * the server reports the shopper as signed in. Must be called from a click handler, otherwise
 * the browser blocks the popup.
 *
 * @param {Object} [options]
 * @param {boolean} [options.signUp] Open the page on its create-account form.
 * @returns {Promise<boolean>} True when the shopper signed in, false when they closed the popup
 *   or the wait timed out. Rejects with a readable message when sign-in could not start.
 */
export default async function signInWithPopup({ signUp = false } = {}) {
  // Opened first, synchronously, so the click still counts as the user's action; the real
  // address is set once the server has answered.
  const popup = window.open('', 'frescopa-assistant-signin', 'popup,width=520,height=780');
  if (!popup) {
    throw new Error('Your browser blocked the sign-in window. Allow pop-ups for this site and try again.');
  }

  try {
    const status = await getAuthStatus();
    if (status.available && !status.configured) {
      throw new Error('Sign-in is not set up on the shopping assistant server yet.');
    }
    const url = new URL(await startLogin());
    if (signUp) url.searchParams.set(SIGN_UP_PARAM, 'true');
    popup.location.href = url.href;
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

let silentAttemptFor;

/**
 * Signs the assistant in when the shopper is already signed in on the site. The site's sign-in
 * page answers an OAuth request without showing anything when the shopper is signed in, so it
 * runs in a hidden frame and needs no click. Tried once per site session; on failure the shopper
 * can still sign in from the chat.
 *
 * @returns {Promise<boolean>} True when the assistant is signed in afterwards.
 */
export async function signInIfSignedInOnSite() {
  const siteToken = getSiteToken();
  if (!siteToken) {
    silentAttemptFor = undefined;
    return false;
  }
  if (silentAttemptFor === siteToken) return false;
  silentAttemptFor = siteToken;

  const status = await getAuthStatus();
  if (status.authenticated) return true;
  if (!status.available || !status.configured) return false;

  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  try {
    frame.src = await startLogin();
    document.body.append(frame);
    const started = Date.now();
    while (Date.now() - started < SILENT_MAX_WAIT_MS) {
      // eslint-disable-next-line no-await-in-loop
      await sleep(SILENT_POLL_MS);
      // eslint-disable-next-line no-await-in-loop
      if ((await getAuthStatus()).authenticated) {
        rememberSignIn();
        return true;
      }
    }
  } catch (err) {
    // The shopper keeps chatting; the chat offers the sign-in button when it is needed.
  } finally {
    frame.remove();
  }
  return false;
}
