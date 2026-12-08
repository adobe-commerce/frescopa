import { getProductLink } from '../../scripts/commerce.js';

function formatAmount({ value, currency } = {}) {
  if (typeof value !== 'number') return '';
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency || 'USD' }).format(value);
  } catch (e) {
    return `$${value.toFixed(2)}`;
  }
}

/** Handles SimpleProductView `price` and ComplexProductView `priceRange` shapes. */
function renderPrice(product) {
  const el = document.createElement('p');
  el.className = 'sa-product-price';
  const final = product.price?.final?.amount;
  const regular = product.price?.regular?.amount;
  if (final) {
    el.textContent = formatAmount(final);
    if (regular && regular.value > final.value) {
      el.classList.add('sa-product-price--sale');
      const was = document.createElement('s');
      was.textContent = formatAmount(regular);
      el.append(' ', was);
    }
    return el;
  }
  const min = product.priceRange?.minimum?.final?.amount;
  const max = product.priceRange?.maximum?.final?.amount;
  if (min) {
    el.textContent = max && max.value !== min.value
      ? `${formatAmount(min)} – ${formatAmount(max)}`
      : formatAmount(min);
    return el;
  }
  return null;
}

function renderOptions(options = []) {
  const container = document.createElement('div');
  container.className = 'sa-product-options';
  options.filter((o) => o.values?.length).forEach((option) => {
    const group = document.createElement('fieldset');
    group.className = 'sa-option-group';
    group.dataset.optionTitle = option.title || '';
    const legend = document.createElement('legend');
    legend.textContent = option.title || 'Option';
    group.append(legend);

    const firstInStock = option.values.findIndex((v) => v.inStock !== false);
    option.values.forEach((value, index) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sa-option';
      btn.textContent = value.title || value.id;
      btn.dataset.value = value.id;
      btn.dataset.title = value.title || value.id;
      btn.disabled = value.inStock === false;
      btn.setAttribute('aria-pressed', String(index === firstInStock));
      btn.addEventListener('click', () => {
        group.querySelectorAll('.sa-option').forEach((b) => b.setAttribute('aria-pressed', 'false'));
        btn.setAttribute('aria-pressed', 'true');
      });
      group.append(btn);
    });
    container.append(group);
  });
  return container.children.length ? container : null;
}

function selectedOptions(card) {
  const groups = [...card.querySelectorAll('.sa-option-group')];
  const picked = groups.map((group) => ({
    title: group.dataset.optionTitle,
    button: group.querySelector('.sa-option[aria-pressed="true"]'),
  }));
  return {
    complete: picked.every((p) => p.button),
    text: picked.filter((p) => p.button).map((p) => `${p.title}: ${p.button.dataset.title}`).join(', '),
    values: picked.filter((p) => p.button).map((p) => p.button.dataset.value),
  };
}

/** Same URL rule as the extension: use `urlKey`, or slugify the name when it is missing. */
function productHref(product, name) {
  if (!product.sku) return product.url;
  const urlKey = product.urlKey || String(name).toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return urlKey ? getProductLink(urlKey, product.sku) : product.url;
}

/**
 * @param {Object} product Product from the `/api/chat` `products` array.
 * @param {(sku: string, options: {text: string, values: string[]}) => Promise} onAddToCart
 */
export default function renderProductCard(product, onAddToCart) {
  const card = document.createElement('article');
  card.className = 'sa-product';
  const name = product.name || product.title || product.sku;
  const href = productHref(product, name);
  const imageUrl = product.images?.[0]?.url || product.image;

  if (imageUrl) {
    const img = document.createElement('img');
    img.src = imageUrl;
    img.alt = '';
    img.loading = 'lazy';
    img.className = 'sa-product-image';
    if (href) {
      // The name below is the accessible link; the image link is a mouse-only shortcut.
      const imageLink = document.createElement('a');
      imageLink.href = href;
      imageLink.tabIndex = -1;
      imageLink.setAttribute('aria-hidden', 'true');
      imageLink.append(img);
      card.append(imageLink);
    } else {
      card.append(img);
    }
  }

  const title = document.createElement(href ? 'a' : 'p');
  title.className = 'sa-product-name';
  title.textContent = name;
  if (href) title.href = href;
  card.append(title);

  const price = renderPrice(product);
  if (price) card.append(price);

  const options = renderOptions(product.options);
  if (options) card.append(options);

  if (href) {
    card.classList.add('sa-product--linked');
    // Clicking empty areas of the card (e.g. around the price) opens the product too.
    card.addEventListener('click', (e) => {
      if (e.target.closest('a, button, fieldset')) return;
      window.location.assign(href);
    });
  }
  const error = document.createElement('p');
  error.className = 'sa-product-error';
  error.setAttribute('role', 'alert');

  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'sa-product-add';
  const inStock = product.inStock !== false;
  add.textContent = inStock ? 'Add to cart' : 'Out of stock';
  add.disabled = !inStock || !product.sku;
  add.addEventListener('click', async () => {
    const picked = selectedOptions(card);
    if (!picked.complete) {
      error.textContent = 'Please choose all options.';
      return;
    }
    error.textContent = '';
    add.disabled = true;
    add.classList.add('is-loading');
    try {
      await onAddToCart(product.sku, picked);
    } finally {
      add.disabled = false;
      add.classList.remove('is-loading');
    }
  });

  card.append(add, error);
  return card;
}
