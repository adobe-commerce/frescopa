import { completeGooglePay, requestGooglePay } from './api.js';

const GOOGLE_PAY_LIB = 'https://pay.google.com/gp/p/js/pay.js';
let libPromise;

function loadGooglePayLib() {
  if (window.google?.payments?.api) return Promise.resolve();
  if (!libPromise) {
    libPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = GOOGLE_PAY_LIB;
      script.async = true;
      script.onload = resolve;
      script.onerror = () => {
        libPromise = null;
        reject(new Error('Could not load Google Pay'));
      };
      document.head.append(script);
    });
  }
  return libPromise;
}

function formatTotal({ totalPrice, currencyCode }) {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency: currencyCode })
    .format(Number(totalPrice));
}

/**
 * Renders the Google Pay checkout card for a cart the agent prepared.
 * The card token only goes to the assistant server's payment endpoints (which pass it to
 * PayPal); it is never put in the chat or sent to the language model.
 *
 * @param {string} cartId
 * @param {(result: {text: string, error?: boolean, paid?: boolean}) => void} onResult
 *   Called once with the outcome so the chat can report it and refresh the cart.
 * @returns {HTMLElement}
 */
export default function renderGooglePay(cartId, onResult) {
  const card = document.createElement('div');
  card.className = 'sa-pay';
  card.innerHTML = `
    <div class="sa-pay-total"><span>Total due</span><strong></strong></div>
    <div class="sa-pay-button"></div>
    <p class="sa-pay-status" role="status"></p>`;
  const totalEl = card.querySelector('.sa-pay-total strong');
  const buttonEl = card.querySelector('.sa-pay-button');
  const statusEl = card.querySelector('.sa-pay-status');
  const setStatus = (text, kind = '') => {
    statusEl.textContent = text;
    statusEl.className = `sa-pay-status${kind ? ` sa-pay-status--${kind}` : ''}`;
  };

  async function init() {
    if (!window.isSecureContext) {
      setStatus('Google Pay needs a secure (https) page.', 'error');
      return;
    }
    let req;
    try {
      [req] = await Promise.all([requestGooglePay(cartId), loadGooglePayLib()]);
    } catch (err) {
      setStatus(err.message || 'Google Pay is unavailable.', 'error');
      return;
    }

    const tx = req.transactionInfo;
    totalEl.textContent = formatTotal(tx);
    const client = new window.google.payments.api.PaymentsClient({ environment: req.environment });
    const base = { apiVersion: req.apiVersion, apiVersionMinor: req.apiVersionMinor };
    try {
      const ready = await client.isReadyToPay({
        ...base,
        allowedPaymentMethods: req.allowedPaymentMethods,
      });
      if (!ready.result) throw new Error('not ready');
    } catch (err) {
      setStatus('Google Pay is not available in this browser.', 'error');
      return;
    }

    let busy = false;
    const pay = async () => {
      if (busy) return;
      busy = true;
      setStatus('');
      let paymentData;
      try {
        paymentData = await client.loadPaymentData({
          ...base,
          allowedPaymentMethods: req.allowedPaymentMethods,
          merchantInfo: req.merchantInfo,
          transactionInfo: tx,
        });
      } catch (err) {
        busy = false;
        // Closing the Google Pay sheet is not an error.
        if (err?.statusCode !== 'CANCELED') {
          setStatus(err?.statusMessage || 'Google Pay could not complete the request.', 'error');
        }
        return;
      }

      setStatus('Processing payment…');
      buttonEl.classList.add('is-disabled');
      try {
        const order = await completeGooglePay(
          cartId,
          paymentData.paymentMethodData,
          paymentData.email,
        );
        buttonEl.remove();
        setStatus(`Payment approved. Order #${order.order_number} placed.`, 'success');
        onResult({
          paid: true,
          text: `Your Google Pay payment was approved and order **#${order.order_number}** has been placed. Thank you!`,
        });
      } catch (err) {
        if (err.outcomeUnknown) {
          buttonEl.remove();
          setStatus('The payment outcome is unknown. Check your orders before trying again.', 'error');
          onResult({
            error: true,
            text: 'I could not confirm whether the order was placed. Please check your orders before paying again.',
          });
        } else {
          buttonEl.classList.remove('is-disabled');
          setStatus(err.message || 'Payment failed.', 'error');
          onResult({
            error: true,
            text: `The Google Pay payment failed: ${err.message || 'unknown error'}. You can try again or choose another payment method.`,
          });
        }
      } finally {
        busy = false;
      }
    };

    buttonEl.append(client.createButton({
      onClick: pay,
      buttonType: 'pay',
      buttonColor: 'black',
      buttonSizeMode: 'fill',
      buttonRadius: 8,
      buttonLocale: navigator.language.split('-')[0],
      allowedPaymentMethods: req.allowedPaymentMethods,
    }));
  }

  init();
  return card;
}
