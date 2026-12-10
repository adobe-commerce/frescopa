import createChat from './chat.js';

/** Inline variant: authors can place the assistant on a page as a block. */
export default function decorate(block) {
  createChat(block);
}
