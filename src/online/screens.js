// The online screens: a view from src/online/flow.js in, HTML out, and the presses back to its actions.
// Nothing here decides anything. Main.js puts the HTML in the menu panel, binds it, and patches it
// while the screen stays the same.

import './online.css';
import { wireCodePad } from './code-pad.js';

const SLOW_SEARCH = 30; // s without another player before a private room is offered
const COPIED_MS = 2000;

const esc = (text) => String(text ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const lapsText = (laps) => (laps === 1 ? '1 lap' : laps + ' laps');
const clockText = (seconds) => {
  const whole = Math.max(0, Math.floor(seconds || 0));
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
};

// ---- Pieces ----
// `first` marks the control that has the focus when the screen opens. The ids are the ones the page
// and src/audio/ui-sounds.js know: going back sounds different from going on.
const BACK = { id: 'cancel-panel' };
const LEAVE = { id: 'online-leave' };
const button = (act, label, { id = '', cls = '', attrs = '' } = {}) =>
  `<button type="button" data-act="${act}"${id && ` id="${id}"`}${cls && ` class="${cls}"`}${attrs && ' ' + attrs}>${label}</button>`;
const first = (options = {}) => ({ ...options, attrs: 'data-first' + (options.attrs ? ' ' + options.attrs : '') });
const rows = (...buttons) => `<div class="timing-rows">${buttons.join('')}</div>`;
// These stay in the page while empty. A screen reader only reads out changes to a line it already knows.
const inlineMessage = (message, id = '') =>
  `<p class="online-message" role="alert"${id && ` id="${id}"`}>${message ? `${message.title ? `<b>${esc(message.title)}</b> ` : ''}${esc(message.text)}` : ''}</p>`;

const ACTION_LABELS = { signin: 'Sign in', reload: 'Reload the page', retry: 'Try again' };
const ACTION_CALLS = { signin: 'signIn', reload: 'reload', retry: 'retry' };
const actionButton = (message) =>
  Object.hasOwn(ACTION_CALLS, message?.action ?? '') ? button(ACTION_CALLS[message.action], ACTION_LABELS[message.action], first()) : '';

function playersList(players, seats) {
  const empty = Math.max(0, (seats || 0) - players.length);
  const people = players.map((p, i) => {
    const away = p.connected === false;
    const state = away ? 'Reconnecting' : p.ready ? 'Ready' : 'Not ready';
    return `<li data-key="p-${esc(p.key ?? i)}"${p.me ? ' class="mine"' : ''}>${nameCell(p.name, p.me, withTitle(p.title, p.car))}<em${p.ready && !away ? ' class="is-ready"' : ''}>${state}</em></li>`;
  });
  if (empty) people.push(`<li data-key="cpu" class="online-cpu">${empty === 1 ? '1 computer driver fills the empty seat' : empty + ' computer drivers fill the empty seats'}</li>`);
  return `<ul class="online-list" role="list" aria-label="Players">${people.join('')}</ul>`;
}
// Names come from other people: escaped, and kept from turning the text around them.
const withTitle = (title, car) => (title ? `${title} · ${car}` : car);
const nameCell = (name, me, detail) =>
  `<span class="online-who"><span class="online-name"><bdi>${esc(name || 'Player')}</bdi>${me ? '<i>You</i>' : ''}</span><small>${esc(detail)}</small></span>`;

function readyButton({ courseReady, saidReady, connection }) {
  const usable = courseReady && connection !== 'reconnecting';
  // Not `disabled`: the button keeps the focus, so Enter or A while the circuit loads does nothing
  // instead of pressing Leave room.
  return button('ready', !courseReady ? 'Loading circuit' : saidReady ? 'Not ready yet' : 'Ready', {
    id: 'online-ready', cls: 'primary', attrs: `data-first data-to="${!saidReady}" aria-disabled="${!usable}"`,
  });
}

// ---- Screens ----
const ROOM_TITLES = { private: 'Private room', party: 'Your party' };
const SCREENS = {
  checking: {
    title: () => 'Race online',
    body: () => '<p>Connecting to the hub.</p>' + rows(button('close', 'Cancel', first(BACK))),
  },
  // Opens by itself when the player came here with their party.
  party: {
    title: () => 'Your party races here',
    body: ({ connection }) => `<p role="status">${connection === 'reconnecting' ? 'The connection dropped. Reconnecting.' : 'Getting the race room ready.'}</p>`
      + rows(button('cancel', 'Play alone', first(BACK))),
  },
  connecting: {
    title: ({ kind }) => ROOM_TITLES[kind] ?? 'Race found',
    body: ({ kind }) => `<p>${kind === 'quick' ? 'Joining the other players.' : 'Joining the room.'}</p>`
      + rows(button('cancel', 'Cancel', first(BACK))),
  },
  blocked: {
    title: ({ message }) => message?.title || 'Online racing is not available',
    body({ message }) {
      const text = message?.text || '', act = actionButton(message);
      return `<p role="alert">${esc(text)}</p>`
        + (/single[- ]player/i.test(text) ? '' : '<p data-key="single">Single player still works.</p>')
        + rows(act, button('close', 'Back', act ? BACK : first(BACK)));
    },
  },
  menu: {
    title: () => 'Race online',
    body({ racer, playersOnline, message }) {
      const online = playersOnline > 0 ? `<b>${playersOnline === 1 ? '1 player' : playersOnline + ' players'} racing online now.</b> ` : '';
      return `<div class="online-racer"><p>Racing as <b>${esc(racer.driver)}</b> in <b>${esc(racer.car)}</b></p>${button('changeRacer', 'Change driver and car')}</div>`
        + `<p>${online}Up to six players in each race.</p>`
        + inlineMessage(message)
        + rows(button('find', 'Find a race', first()), button('showCreate', 'Create a private room'),
          button('showCode', 'Join with a code'), button('close', 'Back to main menu', { ...BACK, cls: 'section-break' }));
    },
  },
  create: {
    title: () => 'New private room',
    body: ({ courses = [], courseId, message }) => '<p>Pick a circuit. You get a code to share with your friends.</p>'
      + inlineMessage(message)
      + `<div class="timing-rows"><label class="setting-row" for="online-course">Circuit<select id="online-course" data-first>${courses
        .map((c) => `<option value="${esc(c.id)}"${c.id === courseId ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>`
      + button('create', 'Create room') + button('back', 'Back', BACK) + '</div>',
  },
  code: {
    title: () => 'Join with a code',
    body: ({ codeText, message }) => `<form class="online-code" novalidate>
      <label for="room-code-field">Room code</label>
      <input id="room-code-field" name="room-code" type="text" inputmode="text" enterkeyhint="go" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" aria-describedby="room-code-help room-code-pad room-code-error" aria-invalid="${!!message}" data-first value="${esc(codeText)}">
      <p id="room-code-help">Six letters and numbers from the player who made the room.</p>
      <p id="room-code-pad" data-keep></p><span class="online-sr" id="room-code-said" role="status" data-keep></span>
      ${inlineMessage(message, 'room-code-error')}
      <div class="timing-rows"><button type="submit" id="online-join">Join room</button>${button('back', 'Back', BACK)}</div></form>`,
  },
  searching: {
    title: () => 'Finding a race',
    body({ seconds, connection }) {
      const slow = seconds >= SLOW_SEARCH, away = connection === 'reconnecting';
      return `<p class="online-clock" role="timer">${clockText(seconds)}</p><p>${away ? 'The connection dropped. Reconnecting.' : 'Looking for other players.'}</p>`
        + `<p role="status">${slow ? 'No race yet. You can keep waiting, or race friends in a private room.' : ''}</p>`
        + rows(button('cancel', 'Cancel', first(BACK)), slow ? button('showCreate', 'Create a private room instead') : '');
    },
  },
  lobby: {
    title: ({ kind }) => ROOM_TITLES[kind] ?? 'Race lobby',
    body(view) {
      const { kind, room, players = [], connection, note } = view, code = room?.code;
      const share = kind === 'private' && code ? `<div class="online-share" data-key="share">
        <div class="online-code-row"><strong id="room-code" aria-hidden="true">${esc(code)}</strong><span class="online-sr">Room code: ${esc([...code].join(' '))}</span>${button('copy', 'Copy code', { id: 'copy-code', attrs: 'data-keep' })}</div>
        <p>Share this code with up to five friends.</p><span class="online-sr" id="copy-said" role="status" data-keep></span></div>` : '';
      return `<div class="online-split">${share}
        <div class="online-people" data-key="people"><p class="online-course">${room ? `${esc(room.courseName)} · ${lapsText(room.laps)}` : ''}</p>${playersList(players, room?.seats)}</div>
        <p data-key="hint">${kind === 'quick' ? 'The race starts when everyone is ready, or after a short wait.'
          : room?.again ? 'The race waits a short time for everyone from the last race. Then it starts when everyone here is ready.'
          : kind === 'party' ? 'The race waits up to a minute for everyone in your party. Then it starts when everyone here is ready.'
          : players.length < 2 ? 'Wait for your friends before you press Ready. If you are the only one here, the race starts without them.'
          : 'The race starts when everyone here is ready.'}</p>
        <div class="online-actions" data-key="actions"><p class="online-status" role="status">${connection === 'reconnecting' ? 'The connection dropped. Reconnecting.' : ''}</p><p class="online-note" aria-live="polite">${esc(note)}</p>${readyButton(view)}${button('leave', 'Leave room', LEAVE)}</div></div>`;
    },
  },
  results: {
    title: () => 'Race complete',
    body({ kind, results, rematch, earned }) {
      const { place, racers, time, laps, rows: standings = [] } = results || {};
      const closed = kind !== 'quick';
      // While the hub offers it, racing the same group again comes first and the other ways on follow.
      const asked = rematch?.state === 'asked', offered = asked || ['open', 'started'].includes(rematch?.state);
      const main = (options) => first({ ...options, cls: 'primary' });
      const list = standings.map((row, i) => `<li data-key="r-${i}"${row.me ? ' class="mine"' : ''}><b class="online-place">${esc(row.place)}</b>${
        nameCell(row.name, row.me, row.cpu ? row.car + ' · Computer' : withTitle(row.title, row.car))}<em>${esc(row.time || 'Did not finish')}</em></li>`).join('');
      return `<div class="online-split"><div class="online-own" data-key="own"><p class="result-time">${esc(time || 'Did not finish')}</p>${
        results ? `<p>${time ? 'Finished' : 'Placed'} ${esc(place ?? '-')} / ${esc(racers)} · ${lapsText(laps)}</p>` : ''}<p class="online-earned" data-key="earned" role="status">${esc(earned)}</p></div>
        <div class="online-people" data-key="people"><ol class="online-list" role="list" aria-label="Results">${list}</ol></div>
        ${closed && !offered && !rematch?.off ? '<p data-key="hint">To race this group again, one player makes a new room and shares its code.</p>' : ''}
        <div class="online-actions is-results" data-key="actions"><p class="online-status" role="status">${
          asked ? 'Getting the next race ready.' : esc(rematch?.text)}</p>${
          offered ? button('raceAgain', 'Race again', main({ id: 'race-again', attrs: `aria-disabled="${asked}"` })) : ''}${
          button('again', closed ? 'New private room' : 'Find another race', offered ? { id: 'again' } : main({ id: 'again' }))}${
          closed && !offered ? button('showCode', 'Join with a code') : ''}${button('close', 'Leave', { id: 'back-home' })}</div></div>`;
    },
  },
  error: {
    title: ({ message }) => message?.title || 'Something went wrong',
    body({ message }) {
      const act = actionButton(message);
      return `<p role="alert">${esc(message?.text || 'The online race stopped.')}</p>`
        + rows(act, button('back', 'Back to online menu', act ? BACK : first(BACK)), button('close', 'Leave', LEAVE));
    },
  },
};

const plainHeading = (title) => `<h2 id="panel-title">${title}</h2>`;

function screenBody(view) {
  const screen = SCREENS[view.screen];
  // tabindex: a place for the focus when the control that had it goes away.
  return `<div class="online-screen" data-screen="${view.screen}" data-kind="${esc(view.kind)}" data-title="${esc(screen.title(view))}" tabindex="-1">${screen.body(view)}</div>`;
}

/** The inner HTML of the menu panel for `view`. Empty while racing: no panel is shown then. */
export function onlineScreenHtml(view, { heading = plainHeading } = {}) {
  if (!Object.hasOwn(SCREENS, view?.screen ?? '')) return '';
  return heading(esc(SCREENS[view.screen].title(view))) + screenBody(view);
}

// ---- Presses ----
const CALLS = {
  create: (actions, root) => actions.create(root.querySelector('#online-course').value),
  ready: (actions, root, el) => actions.ready(el.dataset.to === 'true'),
  copy: (actions, root, el) => copyCode(root, el),
};
const boundActions = new WeakMap();

function wire(root, actions) {
  // onclick, not a listener: wiring the same button twice still makes one call.
  for (const el of root.querySelectorAll('[data-act]')) {
    el.onclick = () => {
      if (el.getAttribute('aria-disabled') === 'true') return;
      const act = el.dataset.act;
      if (CALLS[act]) CALLS[act](actions, root, el);
      else actions[act]();
    };
  }
}

function wireCode(form, actions) {
  const field = form.querySelector('input');
  const stopSpelling = wireCodePad(field, {
    help: form.querySelector('#room-code-pad'), said: form.querySelector('#room-code-said'),
    join: () => form.querySelector('#online-join').click(),
  });
  const upper = () => {
    const text = field.value.toUpperCase();
    if (text === field.value) return;
    const { selectionStart, selectionEnd } = field;
    field.value = text;
    field.setSelectionRange(selectionStart, selectionEnd);
  };
  // Android keyboards compose a word as it is typed, and changing the text under them doubles letters.
  // online.css shows capitals meanwhile.
  field.oninput = (e) => { stopSpelling(); if (!e.isComposing) upper(); };
  field.addEventListener('compositionend', upper);
  // The page's menu keys (arrows, P) are letters and caret moves in here. It still gets the ones that leave the field.
  field.onkeydown = (e) => { if (!['Escape', 'Tab', 'ArrowUp', 'ArrowDown'].includes(e.key)) e.stopPropagation(); };
  form.onsubmit = (e) => {
    e.preventDefault();
    stopSpelling();
    upper();
    // Emptied first, so the same mistake made twice is also read out twice.
    form.querySelector('#room-code-error').textContent = '';
    actions.join(field.value);
  };
}

const copyTimers = new WeakMap();
async function copyCode(root, el) {
  const code = root.querySelector('#room-code'), said = root.querySelector('#copy-said');
  let copied = false;
  try {
    await navigator.clipboard.writeText(code.textContent);
    copied = true;
  } catch {
    // No clipboard on this page, or not allowed: select the code so the player can copy it.
    const range = document.createRange(), selection = getSelection();
    range.selectNodeContents(code);
    selection.removeAllRanges();
    selection.addRange(range);
    try { copied = !!document.execCommand?.('copy'); } catch { /* the code stays selected */ }
  }
  el.textContent = copied ? 'Copied' : 'Code selected';
  said.textContent = copied ? 'Room code copied.' : 'The room code is selected. Copy it from here.';
  clearTimeout(copyTimers.get(el));
  copyTimers.set(el, setTimeout(() => { el.textContent = 'Copy code'; said.textContent = ''; }, COPIED_MS));
}

/** Hooks up a freshly shown screen and puts the focus where the player most likely goes next. */
export function bindOnlineScreen(root, view, actions) {
  boundActions.set(root, actions);
  wire(root, actions);
  const form = root.querySelector('.online-code');
  if (form) wireCode(form, actions);
  const start = root.querySelector('[data-first]');
  start?.focus({ preventScroll: true });
  // A code that was refused is most often typed again from the start.
  if (start?.tagName === 'INPUT' && start.value) start.select();
}

// ---- Updates in place ----
const keyOf = (node) => (node.nodeType === 1 ? node.id || node.dataset.key || node.dataset.act || '' : '');

function morph(node, next) {
  if (node.nodeType !== 1) {
    if (node.data !== next.data) node.data = next.data;
    return;
  }
  // The copy button says "Copied" for a moment by itself.
  if ('keep' in node.dataset) return;
  const typed = node.tagName === 'INPUT', picked = node.tagName === 'SELECT' ? node.value : null;
  for (const { name } of [...node.attributes]) if (!next.hasAttribute(name)) node.removeAttribute(name);
  for (const { name, value } of [...next.attributes]) {
    if (!(typed && name === 'value') && node.getAttribute(name) !== value) node.setAttribute(name, value);
  }
  morphChildren(node, next);
  if (picked && node.value !== picked && [...node.options].some((o) => o.value === picked)) node.value = picked;
}

function morphChildren(node, next) {
  const wanted = [...next.childNodes], keys = new Set(wanted.map(keyOf).filter(Boolean));
  const kept = new Map();
  for (const child of [...node.childNodes]) {
    const key = keyOf(child);
    if (!key) continue;
    if (keys.has(key)) kept.set(key, child); else child.remove();
  }
  let at = node.firstChild;
  for (const want of wanted) {
    const key = keyOf(want), have = key ? kept.get(key) : at;
    if (!have || have.nodeName !== want.nodeName || keyOf(have) !== key) { node.insertBefore(want, at); continue; }
    if (have === at) at = at.nextSibling; else node.insertBefore(have, at);
    morph(have, want);
  }
  while (at) { const gone = at; at = at.nextSibling; gone.remove(); }
}

/** Updates a shown screen in place. False when `view` needs a full redraw: another screen, or another title. */
export function patchOnlineScreen(root, view) {
  const shown = root?.querySelector('.online-screen');
  if (!shown || !Object.hasOwn(SCREENS, view?.screen ?? '')) return false;
  const template = document.createElement('template');
  template.innerHTML = screenBody(view);
  const next = template.content.firstElementChild;
  if (['screen', 'kind', 'title'].some((k) => shown.dataset[k] !== next.dataset[k])) return false;
  const focused = shown.contains(document.activeElement);
  morph(shown, next);
  if (boundActions.has(root)) wire(root, boundActions.get(root));
  if (focused && !shown.contains(document.activeElement)) shown.focus({ preventScroll: true });
  return true;
}
