const ESCAPES = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
};

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ESCAPES[c]);

function safeHref(url) {
  return /^(https?:\/\/|\/)/i.test(url) ? url : null;
}

function formatInline(text) {
  return text
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*?)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, url) => {
      const href = safeHref(url.replace(/&amp;/g, '&'));
      return href ? `<a href="${escapeHtml(href)}">${label}</a>` : label;
    });
}

/**
 * Minimal markdown (paragraphs, headings, lists, bold, italic, code, links) for agent replies.
 * Input is HTML-escaped first, so only the tags produced here can appear in the output.
 */
export default function formatMarkdown(markdown = '') {
  const lines = escapeHtml(markdown).split('\n');
  const html = [];
  let list = null;
  let paragraph = [];

  const flushParagraph = () => {
    if (paragraph.length) html.push(`<p>${formatInline(paragraph.join('<br>'))}</p>`);
    paragraph = [];
  };
  const flushList = () => {
    if (list) html.push(`<${list.tag}>${list.items.map((i) => `<li>${formatInline(i)}</li>`).join('')}</${list.tag}>`);
    list = null;
  };

  lines.forEach((raw) => {
    const line = raw.trim();
    const heading = line.match(/^#{1,4}\s+(.*)$/);
    const ordered = line.match(/^\d+[.)]\s+(.*)$/);
    const unordered = line.match(/^[-*•]\s+(.*)$/);

    if (!line) {
      flushParagraph();
      flushList();
    } else if (heading) {
      flushParagraph();
      flushList();
      html.push(`<p class="sa-heading">${formatInline(heading[1])}</p>`);
    } else if (ordered || unordered) {
      flushParagraph();
      const tag = ordered ? 'ol' : 'ul';
      if (list?.tag !== tag) {
        flushList();
        list = { tag, items: [] };
      }
      list.items.push((ordered || unordered)[1]);
    } else {
      flushList();
      paragraph.push(line);
    }
  });
  flushParagraph();
  flushList();
  return html.join('');
}
