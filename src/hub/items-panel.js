// The Items panel: the view of src/hub/items.js in, HTML out, and the presses back to `actions`.
// Nothing here decides anything. Every name and text of an item comes from the hub, so all of it is escaped.

import './items.css';

const esc = (text) => String(text ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

const SLOT_NAMES = { trail: 'Trail', passenger: 'Passenger', decal: 'Decal' };

function statusText({ state, ended, slots }) {
  if (state === 'signin') return ended ? 'Sign in again to change your items.' : 'Sign in to wear items from other games on your kart.';
  if (state === 'unsupported') return 'This hub does not have items yet.';
  if (state === 'loading') return 'Loading your items.';
  if (state === 'failed') return 'Your items could not be loaded.';
  return slots.some((slot) => slot.items.length)
    ? 'Items from other games, on your own kart. Only you see them.' : 'You have no items for your kart yet.';
}

const NOTICES = {
  not_owned: (name) => `You do not have ${name || 'this item'} any more.`,
  bad_slot: (name) => `${name || 'This item'} cannot be worn here.`,
  stale_seq: () => 'Your items were changed on another page. This is what you wear now.',
  old: () => 'Your items could not be loaded again. This is the last list.',
  unsaved: () => 'The hub did not save this. Try again.',
};
const noticeText = (notice) => (notice ? (NOTICES[notice.reason] ?? NOTICES.unsaved)(notice.name) : '');

// ---- Pieces ----
// For `patch`: an element holds text or other elements, never both, and `data-key` names it among its neighbours.
const choice = (slot, { id, name, text }, chosen) =>
  `<button type="button" data-key="${esc(slot + ':' + id)}" data-slot="${slot}" data-item="${esc(id)}" aria-pressed="${chosen}"><b>${esc(name)}</b>${text ? `<small>${esc(text)}</small>` : ''}</button>`;

const slotGroup = ({ slot, chosen, items }) =>
  `<div class="items-slot" role="group" aria-labelledby="items-slot-${slot}" data-key="${slot}"><h3 id="items-slot-${slot}">${SLOT_NAMES[slot]}</h3><div class="items-choices">${
    choice(slot, { id: '', name: 'None' }, chosen === null)}${items.map((item) => choice(slot, item, item.id === chosen)).join('')}</div></div>`;

/** Items that are only told about here: nothing to press. */
const itemList = (key, title, items) => `<div class="items-list" data-key="${key}"><h3 id="items-${key}-title">${title}</h3><ul role="list" aria-labelledby="items-${key}-title">${
  items.map(({ id, name, text, howTo }) => `<li data-key="${esc(id)}"><b>${esc(name)}</b>${
    howTo ? `<span data-key="how">${esc(howTo)}</span>` : ''}${text ? `<span data-key="use">${esc(text)}</span>` : ''}</li>`).join('')}</ul></div>`;

const act = (id, label, attrs = '') => `<button type="button" id="${id}"${attrs}>${label}</button>`;

function body(view) {
  const { state, slots, notice, retrying } = view;
  // While it loads again the button stays, so a second press of Enter or A does nothing instead of pressing Close.
  const retry = state === 'failed' || notice?.reason === 'old' || retrying;
  return `<div class="items-screen" data-state="${state}" tabindex="-1">`
    // Both lines stay in the page while empty: a screen reader only reads out changes to a line it knows.
    + `<p data-key="status" role="status">${esc(statusText(view))}</p>`
    + `<p data-key="notice" class="items-notice" role="alert">${esc(noticeText(notice))}</p>`
    + (state === 'ready' && slots.some((slot) => slot.items.length) ? `<div class="items-slots" data-key="slots">${slots.map(slotGroup).join('')}</div>` : '')
    + (state === 'ready' && view.own.length ? itemList('own', 'From Sproto Racer', view.own) : '')
    + (state === 'ready' && view.title ? `<p data-key="title">${esc(`Your title: ${view.title}. Titles are chosen in the plaza.`)}</p>` : '')
    + (state === 'ready' && view.toEarn.length ? itemList('earn', 'Still to earn', view.toEarn) : '')
    + `<div class="timing-rows" data-key="actions">${state === 'signin' ? act('items-signin', 'Sign in') : ''}${
      retry ? act('items-retry', retrying ? 'Loading' : 'Try again', ` aria-disabled="${retrying}"`) : ''}${
      act('items-close', 'Close')}</div></div>`;
}

const plainHeading = (title) => `<h2 id="panel-title">${title}</h2>`;

/** The inner HTML of the menu panel. `heading` draws the title in the style of the other panels. */
export function itemsPanelHtml(view, { heading = plainHeading } = {}) {
  return heading('Items') + body(view);
}

const BUTTONS = { 'items-signin': 'signIn', 'items-retry': 'retry', 'items-close': 'close' };

/** A press here by accident changes nothing: what is worn already, or the way out. */
const quietControl = (root) => root.querySelector('[aria-pressed="true"]') ?? root.querySelector('#items-close');

/** Hooks up a freshly shown panel and puts the focus where the player most likely starts. */
export function bindItemsPanel(root, view, actions) {
  const screen = root.querySelector('.items-screen');
  // One handler for all buttons, so the ones that a patch adds work too.
  screen.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button || button.getAttribute('aria-disabled') === 'true') return;
    if ('slot' in button.dataset) actions.wear(button.dataset.slot, button.dataset.item || null);
    else actions[BUTTONS[button.id]]?.();
  };
  (root.querySelector('#items-signin,#items-retry') ?? quietControl(root)).focus({ preventScroll: true });
}

// ---- Updates in place ----
const keyOf = (el) => el.dataset.key || el.id || el.tagName;

function patch(node, next) {
  for (const { name } of [...node.attributes]) if (!next.hasAttribute(name)) node.removeAttribute(name);
  for (const { name, value } of [...next.attributes]) if (node.getAttribute(name) !== value) node.setAttribute(name, value);
  if (!next.firstElementChild) {
    if (node.textContent !== next.textContent) node.textContent = next.textContent;
    return;
  }
  const keys = new Set([...next.children].map(keyOf));
  for (const child of [...node.children]) if (!keys.has(keyOf(child))) child.remove();
  let at = node.firstElementChild;
  for (const want of [...next.children]) {
    const have = [...node.children].find((child) => keyOf(child) === keyOf(want));
    if (!have) { node.insertBefore(want, at); continue; }
    if (have === at) at = at.nextElementSibling; else node.insertBefore(have, at);
    patch(have, want);
  }
}

/** Updates the shown panel in place. False when `root` does not show it. */
export function patchItemsPanel(root, view) {
  const screen = root?.querySelector('.items-screen');
  if (!screen) return false;
  const template = document.createElement('template');
  template.innerHTML = body(view);
  const focused = screen.contains(document.activeElement) ? document.activeElement : null, slot = focused?.dataset.slot;
  patch(screen, template.content.firstElementChild);
  // The control that had the focus is gone.
  if (focused && !screen.contains(document.activeElement)) {
    ((slot && screen.querySelector(`[data-slot="${slot}"][aria-pressed="true"]`)) || quietControl(screen)).focus({ preventScroll: true });
  }
  return true;
}
