import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SDK_NEXT } from '../src/hub/sdk-next.js';
import { bindOnlineScreen, onlineScreenHtml, patchOnlineScreen } from '../src/online/screens.js';

const ACTIONS = ['find', 'showCreate', 'create', 'showCode', 'join', 'cancel', 'ready', 'leave', 'back', 'retry', 'again', 'raceAgain',
  'changeRacer', 'signIn', 'reload', 'close'];
const heading = (title) => `<h2 id="panel-title">${title}<i aria-hidden="true">///</i></h2>`;
const view = (screen, more = {}) => ({
  screen, kind: null, message: null, racer: { car: 'Apex', driver: 'Pip' }, playersOnline: null,
  courses: [{ id: 'track07', name: 'Breakwater Bend' }, { id: 'track04', name: 'Orchid Run' }], courseId: 'track04',
  codeText: '', seconds: 0, room: null, players: [], courseReady: false, saidReady: false, connection: 'ok', note: '',
  results: null, rematch: null, ...more,
});
const ROOM = { code: 'ABC234', courseId: 'track07', courseName: 'Breakwater Bend', laps: 3, seats: 6 };
const PIP = { key: 'a', name: 'Pip', car: 'Apex', driver: 'Pip', ready: false, me: true, connected: true };
const NOVA = { key: 'b', name: 'Nova', car: 'Barrage', driver: 'Zed', ready: true, me: false, connected: true };
const lobby = (more = {}) => view('lobby', { kind: 'private', room: ROOM, players: [PIP, NOVA], courseReady: true, ...more });
const RESULTS = {
  place: 2, racers: 3, time: '1:23.456', laps: 3,
  rows: [
    { place: 1, name: 'Nova', car: 'Barrage', time: '1:20.000', me: false, cpu: false },
    { place: 2, name: 'Pip', car: 'Apex', time: '1:23.456', me: true, cpu: false },
    { place: 3, name: 'Gremlin', car: 'Geep', time: null, me: false, cpu: true },
  ],
};

let root, actions;
const $ = (selector) => root.querySelector(selector);
const text = (el = root) => el.textContent.replace(/\s+/g, ' ').trim();
const buttons = () => [...root.querySelectorAll('button')].map((b) => b.textContent);
const press = (label) => {
  const found = [...root.querySelectorAll('button')].filter((b) => b.textContent === label);
  expect(found, 'buttons saying ' + label).toHaveLength(1);
  found[0].click();
};
const calls = () => ACTIONS.flatMap((name) => actions[name].mock.calls.map((args) => [name, ...args]));
function show(shown) {
  root.innerHTML = onlineScreenHtml(shown, { heading });
  bindOnlineScreen(root, shown, actions);
}
// Pressing `label` on a fresh `shown` makes exactly this one call.
function expectPress(shown, label, ...call) {
  for (const name of ACTIONS) actions[name].mockClear();
  show(shown);
  press(label);
  expect(calls()).toEqual([call]);
}

beforeEach(() => {
  document.body.innerHTML = '<div id="overlay"><section class="panel"></section></div>';
  root = document.querySelector('.panel');
  actions = Object.fromEntries(ACTIONS.map((name) => [name, vi.fn()]));
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('every online screen', () => {
  it('has its title, and buttons that make one call each', () => {
    const cases = [
      [view('checking'), 'Race online', [['Cancel', 'close']]],
      [view('connecting', { kind: 'quick' }), 'Race found', [['Cancel', 'cancel']]],
      [view('connecting', { kind: 'private' }), 'Private room', [['Cancel', 'cancel']]],
      [view('menu'), 'Race online', [['Find a race', 'find'], ['Create a private room', 'showCreate'], ['Join with a code', 'showCode'],
        ['Change driver and car', 'changeRacer'], ['Back to main menu', 'close']]],
      [view('create'), 'New private room', [['Create room', 'create', 'track04'], ['Back', 'back']]],
      [view('code'), 'Join with a code', [['Back', 'back']]],
      [view('searching', { kind: 'quick' }), 'Finding a race', [['Cancel', 'cancel']]],
      [view('searching', { kind: 'quick', seconds: 30 }), 'Finding a race', [['Cancel', 'cancel'], ['Create a private room instead', 'showCreate']]],
      [lobby(), 'Private room', [['Ready', 'ready', true], ['Leave room', 'leave']]],
      [lobby({ saidReady: true }), 'Private room', [['Not ready yet', 'ready', false]]],
      [lobby({ kind: 'quick' }), 'Race lobby', [['Ready', 'ready', true], ['Leave room', 'leave']]],
      [view('results', { kind: 'quick', results: RESULTS }), 'Race complete', [['Find another race', 'again'], ['Leave', 'close']]],
      [view('results', { kind: 'private', results: RESULTS }), 'Race complete',
        [['New private room', 'again'], ['Join with a code', 'showCode'], ['Leave', 'close']]],
      [view('results', { kind: 'private', results: RESULTS, rematch: { state: 'open', text: '' } }), 'Race complete',
        [['Race again', 'raceAgain'], ['New private room', 'again'], ['Leave', 'close']]],
      [view('results', { kind: 'quick', results: RESULTS, rematch: { state: 'started', text: 'Rook wants to race again.' } }), 'Race complete',
        [['Race again', 'raceAgain'], ['Find another race', 'again'], ['Leave', 'close']]],
    ];
    for (const [shown, title, presses] of cases) {
      show(shown);
      expect($('#panel-title').textContent, shown.screen).toBe(title + '///');
      for (const [label, ...call] of presses) expectPress(shown, label, ...call);
    }
  });

  it('is empty while racing', () => {
    expect(onlineScreenHtml(view('race'), { heading })).toBe('');
    expect(onlineScreenHtml(null, { heading })).toBe('');
    show(lobby());
    expect(patchOnlineScreen(root, view('race'))).toBe(false);
  });

  it('never shows an error code', () => {
    const message = { code: 'E_ROOM_FULL_42', title: 'That room is full', text: 'Ask for another code.', action: null };
    for (const screen of ['blocked', 'error', 'menu', 'create', 'code']) {
      show(view(screen, { message }));
      expect(text(), screen).toContain('That room is full');
      expect(text(), screen).toContain('Ask for another code.');
      expect(root.innerHTML, screen).not.toContain('E_ROOM_FULL_42');
    }
    for (const screen of ['blocked', 'error']) {
      show(view(screen, { message: { code: 'E_ROOM_FULL_42' } }));
      expect(root.innerHTML).not.toContain('E_ROOM_FULL_42');
      expect(text()).not.toContain('undefined');
    }
  });

  it('still makes one call after being bound twice', () => {
    show(view('menu'));
    bindOnlineScreen(root, view('menu'), actions);
    press('Find a race');
    expect(calls()).toEqual([['find']]);
  });
});

describe('blocked and error', () => {
  const message = (action, text = 'The hub is not answering.') => ({ code: 'x', title: 'No connection', text, action });

  it('offers the way on that the message names', () => {
    for (const [action, label, call] of [['signin', SDK_NEXT ? 'Sign in' : 'Open the hub', 'signIn'], ['reload', 'Reload the page', 'reload'], ['retry', 'Try again', 'retry']]) {
      expectPress(view('blocked', { message: message(action) }), label, call);
      expect(document.activeElement.textContent).toBe(label);
      expectPress(view('error', { message: message(action) }), label, call);
    }
    expectPress(view('blocked', { message: message(null) }), 'Back', 'close');
    expectPress(view('error', { message: message(null) }), 'Back to online menu', 'back');
    expectPress(view('error', { message: message(null) }), 'Leave', 'close');
    show(view('blocked', { message: message(null) }));
    expect(buttons()).toEqual(['Back']);
  });

  it('says once that single player still works', () => {
    const times = () => text().match(/single player/gi)?.length;
    show(view('blocked', { message: message(null) }));
    expect(times()).toBe(1);
    show(view('blocked', { message: message(null, 'Sign in at the hub first. Single player works as always.') }));
    expect(times()).toBe(1);
  });
});

describe('menu', () => {
  it('says who races, and how many are online only when that is known', () => {
    show(view('menu'));
    expect(text()).toContain('Racing as Pip in Apex');
    expect(text().match(/six players/g)).toHaveLength(1);
    expect(document.activeElement.textContent).toBe('Find a race');
    for (const playersOnline of [null, 0]) {
      show(view('menu', { playersOnline }));
      expect(text()).not.toContain('racing online');
    }
    show(view('menu', { playersOnline: 1 }));
    expect(text()).toContain('1 player racing online now');
    expect(patchOnlineScreen(root, view('menu', { playersOnline: 12 }))).toBe(true);
    expect(text()).toContain('12 players racing online now');
  });
});

describe('create', () => {
  it('creates the chosen circuit, and an update leaves the choice alone', () => {
    show(view('create'));
    const select = $('select');
    expect(select.closest('.setting-row')).not.toBeNull();
    expect(select.value).toBe('track04');
    select.value = 'track07';
    expect(patchOnlineScreen(root, view('create', { message: { title: 'No room', text: 'Try again.' } }))).toBe(true);
    expect($('select')).toBe(select);
    expect(select.value).toBe('track07');
    press('Create room');
    expect(calls()).toEqual([['create', 'track07']]);
  });
});

describe('room code form', () => {
  const field = () => $('input');
  function type(value, init = {}) {
    field().value = value;
    field().setSelectionRange(value.length, value.length);
    field().dispatchEvent(new InputEvent('input', { bubbles: true, ...init }));
  }

  it('is a labelled text field that phones leave alone', () => {
    show(view('code', { codeText: 'abc' }));
    expect(field().value).toBe('abc');
    expect(document.activeElement).toBe(field());
    expect($('label').htmlFor).toBe(field().id);
    const attributes = { type: 'text', autocomplete: 'off', autocapitalize: 'characters', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'go', inputmode: 'text' };
    for (const [name, value] of Object.entries(attributes)) expect(field().getAttribute(name), name).toBe(value);
    expect(field().hasAttribute('maxlength')).toBe(false);
  });

  it('turns typing and pastes into capitals without cutting them', () => {
    show(view('code'));
    type('ab');
    expect(field().value).toBe('AB');
    type(' abc-234 ');
    expect(field().value).toBe(' ABC-234 ');
  });

  it('keeps the caret where it was', () => {
    show(view('code'));
    field().value = 'ABxCD';
    field().setSelectionRange(3, 3);
    field().dispatchEvent(new InputEvent('input', { bubbles: true }));
    expect(field().value).toBe('ABXCD');
    expect(field().selectionStart).toBe(3);
  });

  it('waits for a phone keyboard to finish a word before changing it', () => {
    show(view('code'));
    type('abc', { isComposing: true });
    expect(field().value).toBe('abc');
    field().dispatchEvent(new Event('compositionend', { bubbles: true }));
    expect(field().value).toBe('ABC');
  });

  it('joins once with Enter or the button, and does not leave the page', () => {
    show(view('code'));
    type('abc-234');
    // What a browser does for Enter in the field, and for a press on the submit button.
    const submit = new Event('submit', { bubbles: true, cancelable: true });
    $('form').dispatchEvent(submit);
    expect(submit.defaultPrevented).toBe(true);
    expect(calls()).toEqual([['join', 'ABC-234']]);
    expect($('#online-join').type).toBe('submit');
    press('Join room');
    expect(actions.join).toHaveBeenCalledTimes(2);
  });

  it('ties the error to the field, and keeps the text and the focus', () => {
    show(view('code'));
    type('ABC23');
    const typed = field(), alert = $('[role=alert]');
    expect(text(alert)).toBe('');
    expect(typed.getAttribute('aria-describedby').split(' ')).toContain(alert.id);
    const message = { code: 'bad_code', title: 'That is not a room code', text: 'A code has six letters and numbers.', action: null };
    expect(patchOnlineScreen(root, view('code', { message, codeText: 'OTHER' }))).toBe(true);
    expect(field()).toBe(typed);
    expect(typed.value).toBe('ABC23');
    expect(document.activeElement).toBe(typed);
    expect($('[role=alert]')).toBe(alert);
    expect(text(alert)).toContain('A code has six letters and numbers.');
    expect(typed.getAttribute('aria-invalid')).toBe('true');
  });

  it('keeps letters and caret keys from the menu, and lets the others through', () => {
    show(view('code'));
    const heard = [];
    const listen = (e) => heard.push(e.key);
    window.addEventListener('keydown', listen);
    for (const key of ['p', 'ArrowLeft', 'ArrowRight', 'Home', 'Enter', 'Escape', 'Tab', 'ArrowDown', 'ArrowUp']) {
      field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    }
    window.removeEventListener('keydown', listen);
    expect(heard).toEqual(['Escape', 'Tab', 'ArrowDown', 'ArrowUp']);
  });
});

describe('searching', () => {
  it('counts, and offers a private room after 30 seconds without moving the focus', () => {
    show(view('searching', { kind: 'quick', seconds: 7 }));
    expect(text()).toContain('0:07');
    expect(text()).toContain('Looking for other players');
    const cancel = document.activeElement, status = $('[role=status]');
    expect(cancel.textContent).toBe('Cancel');
    expect(patchOnlineScreen(root, view('searching', { kind: 'quick', seconds: 29 }))).toBe(true);
    expect(buttons()).toEqual(['Cancel']);
    expect(patchOnlineScreen(root, view('searching', { kind: 'quick', seconds: 72 }))).toBe(true);
    expect($('[role=timer]').textContent).toBe('1:12');
    expect($('[role=status]')).toBe(status);
    expect(status.textContent).toMatch(/^No race yet\..*private room/);
    expect(document.activeElement).toBe(cancel);
    // While the connection is down nobody is being looked for.
    expect(patchOnlineScreen(root, view('searching', { kind: 'quick', seconds: 73, connection: 'reconnecting' }))).toBe(true);
    expect(text()).toContain('Reconnecting');
    expect(text()).not.toContain('Looking for other players');
    press('Create a private room instead');
    expect(calls()).toEqual([['showCreate']]);
  });
});

describe('lobby', () => {
  const rowsText = () => [...root.querySelectorAll('.online-list li')].map((li) => text(li));

  it('shows the room, the players and the computer drivers', () => {
    show(lobby());
    expect($('#room-code').textContent).toBe('ABC234');
    expect(text()).toContain('Share this code with up to five friends');
    expect(text()).toContain('Breakwater Bend · 3 laps');
    expect(text()).toContain('The race starts when everyone here is ready.');
    expect(rowsText()).toEqual(['PipYouApexNot ready', 'NovaBarrageReady', '4 computer drivers fill the empty seats']);
    show(lobby({ kind: 'quick', room: { ...ROOM, code: null, laps: 1, seats: 3 } }));
    expect($('#room-code')).toBeNull();
    expect(text()).toContain('· 1 lap');
    expect(text()).toContain('The race starts when everyone is ready, or after a short wait.');
    expect(rowsText().at(-1)).toBe('1 computer driver fills the empty seat');
    show(lobby({ room: { ...ROOM, seats: 2 } }));
    expect(rowsText()).toHaveLength(2);
  });

  it('warns a player alone in their room that Ready starts without the friends', () => {
    const alone = lobby();
    show({ ...alone, players: [{ ...alone.players[0], title: 'Duelist' }] });
    expect(rowsText()[0]).toContain('Duelist · ');
    show({ ...alone, players: alone.players.slice(0, 1) });
    expect(text()).toContain('the race starts without them');
    expect(patchOnlineScreen(root, alone)).toBe(true);
    expect(text()).not.toContain('without them');
  });

  it('escapes names, cars and codes that come from other people', () => {
    const name = '<img src=x onerror="boom()">\'&amp;';
    show(lobby({ players: [{ ...NOVA, key: '"><b>', name, car: '<i>' }], note: '<u>x</u>', room: { ...ROOM, courseName: '<s>' } }));
    expect(root.querySelectorAll('img,u,s,small i')).toHaveLength(0);
    expect($('.online-list bdi').textContent).toBe(name);
    expect(patchOnlineScreen(root, lobby({ players: [{ ...NOVA, name: '<script>' }] }))).toBe(true);
    expect($('.online-list bdi').textContent).toBe('<script>');
    show(view('results', { kind: 'quick', results: { ...RESULTS, rows: [{ place: 1, name, car: '<img>', time: null }] } }));
    expect(root.querySelectorAll('img')).toHaveLength(0);
  });

  it('holds Ready until the circuit has loaded, and keeps the focus on it', () => {
    show(lobby({ courseReady: false }));
    const ready = $('#online-ready');
    expect(ready.textContent).toBe('Loading circuit');
    expect(ready.getAttribute('aria-disabled')).toBe('true');
    // Enter and the pad press the focused button: it must not be Leave room.
    expect(document.activeElement).toBe(ready);
    ready.click();
    expect(calls()).toEqual([]);
    expect(patchOnlineScreen(root, lobby())).toBe(true);
    expect($('#online-ready')).toBe(ready);
    expect(document.activeElement).toBe(ready);
    ready.click();
    expect(patchOnlineScreen(root, lobby({ saidReady: true, players: [{ ...PIP, ready: true }, NOVA] }))).toBe(true);
    expect(ready.textContent).toBe('Not ready yet');
    ready.click();
    expect(calls()).toEqual([['ready', true], ['ready', false]]);
  });

  it('says that the connection dropped and holds Ready meanwhile', () => {
    show(lobby());
    const line = $('.online-status');
    expect(line.textContent).toBe('');
    patchOnlineScreen(root, lobby({ connection: 'reconnecting' }));
    expect(line.textContent).toBe('The connection dropped. Reconnecting.');
    $('#online-ready').click();
    expect(calls()).toEqual([]);
    patchOnlineScreen(root, lobby());
    expect(line.textContent).toBe('');
    press('Ready');
    expect(calls()).toEqual([['ready', true]]);
  });

  it('updates only the rows that changed', () => {
    show(lobby());
    const [mine, nova] = root.querySelectorAll('.online-list li');
    const third = { ...NOVA, key: 'c', name: 'Moss', connected: false };
    patchOnlineScreen(root, lobby({ players: [PIP, NOVA, third] }));
    expect(rowsText()).toEqual(['PipYouApexNot ready', 'NovaBarrageReady', 'MossBarrageReconnecting', '3 computer drivers fill the empty seats']);
    patchOnlineScreen(root, lobby({ players: [PIP, third], note: 'Nova dropped out.' }));
    expect(rowsText()).toEqual(['PipYouApexNot ready', 'MossBarrageReconnecting', '4 computer drivers fill the empty seats']);
    expect(root.querySelector('.online-list li')).toBe(mine);
    expect(nova.isConnected).toBe(false);
    expect($('.online-note').textContent).toBe('Nova dropped out.');
  });

  it('writes nothing when nothing changed, so screen readers stay quiet', () => {
    const shown = lobby({ note: 'Nova dropped out.' });
    show(shown);
    const seen = new MutationObserver(() => {});
    seen.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
    expect(patchOnlineScreen(root, { ...shown })).toBe(true);
    expect(seen.takeRecords()).toHaveLength(0);
    // The watcher does see a real change, and only that one.
    patchOnlineScreen(root, { ...shown, note: 'Moss joined.' });
    expect(seen.takeRecords().map((r) => r.type)).toEqual(['characterData']);
    seen.disconnect();
  });

  it('ends up the same as a full redraw', () => {
    const steps = [lobby({ courseReady: false, room: { ...ROOM, code: null } }), lobby(), lobby({ saidReady: true, players: [NOVA, PIP] }),
      lobby({ connection: 'reconnecting', players: [] }), lobby({ note: 'Hello.', players: [PIP] })];
    show(steps[0]);
    const fresh = document.createElement('div');
    for (const step of steps.slice(1)) {
      expect(patchOnlineScreen(root, step)).toBe(true);
      fresh.innerHTML = onlineScreenHtml(step, { heading });
      expect(root.innerHTML).toBe(fresh.innerHTML);
    }
    // A button that arrived with an update works too.
    expect($('#copy-code').onclick).toBeTypeOf('function');
  });

  it('asks for a full redraw when the screen, the kind or the title is another one', () => {
    show(lobby());
    expect(patchOnlineScreen(root, view('menu'))).toBe(false);
    expect(patchOnlineScreen(root, lobby({ kind: 'quick' }))).toBe(false);
    show(view('error', { message: { title: 'One', text: 'a' } }));
    expect(patchOnlineScreen(root, view('error', { message: { title: 'Two', text: 'b' } }))).toBe(false);
    root.innerHTML = '';
    expect(patchOnlineScreen(root, lobby())).toBe(false);
  });
});

describe('copying the room code', () => {
  const clipboard = (writeText) => vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue(writeText && { writeText });
  const settle = () => vi.advanceTimersByTimeAsync(0);
  beforeEach(() => vi.useFakeTimers());

  it('says Copied for a moment, also to screen readers and through an update', async () => {
    const writeText = vi.fn(async () => {});
    clipboard(writeText);
    show(lobby());
    press('Copy code');
    await settle();
    expect(writeText.mock.calls).toEqual([['ABC234']]);
    expect($('#copy-code').textContent).toBe('Copied');
    expect($('#copy-said').textContent).toBe('Room code copied.');
    expect($('#copy-said').getAttribute('role')).toBe('status');
    patchOnlineScreen(root, lobby({ note: 'Moss joined.' }));
    expect($('#copy-code').textContent).toBe('Copied');
    await vi.advanceTimersByTimeAsync(2100);
    expect($('#copy-code').textContent).toBe('Copy code');
    expect($('#copy-said').textContent).toBe('');
  });

  it('selects the code where there is no clipboard, or it is refused', async () => {
    for (const writeText of [null, async () => { throw new Error('denied'); }]) {
      clipboard(writeText);
      show(lobby());
      press('Copy code');
      await settle();
      expect(String(getSelection())).toBe('ABC234');
      expect($('#copy-code').textContent).toBe('Code selected');
      expect($('#copy-said').textContent).toContain('selected');
      getSelection().removeAllRanges();
    }
  });
});

describe('results', () => {
  const rowsText = () => [...root.querySelectorAll('.online-list li')].map((li) => text(li));

  it('says what the race has earned as soon as it is known, without moving the focus', () => {
    show(view('results', { kind: 'quick', results: RESULTS }));
    const line = $('.online-earned');
    expect([line.textContent, line.getAttribute('role')]).toEqual(['', 'status']);
    const focused = document.activeElement;
    expect(patchOnlineScreen(root, view('results', { kind: 'quick', results: RESULTS, earned: 'You earned <b>Racing Stripes</b>.' }))).toBe(true);
    // The same element: a screen reader only reads out a change to a line it knows.
    expect($('.online-earned')).toBe(line);
    expect(line.textContent).toBe('You earned <b>Racing Stripes</b>.');
    expect(document.activeElement).toBe(focused);
  });

  it('shows the place, the time and every racer', () => {
    show(view('results', { kind: 'quick', results: RESULTS }));
    expect($('.result-time').textContent).toBe('1:23.456');
    expect(text()).toContain('Finished 2 / 3 · 3 laps');
    expect(rowsText()).toEqual(['1NovaBarrage1:20.000', '2PipYouApex1:23.456', '3GremlinGeep · ComputerDid not finish']);
    expect([...root.querySelectorAll('.mine')].map((li) => text(li))).toEqual(['2PipYouApex1:23.456']);
    const titled = { ...RESULTS, rows: RESULTS.rows.map((row) => (row.me ? { ...row, title: '<i>Duelist' } : row)) };
    show(view('results', { kind: 'quick', results: titled }));
    expect(rowsText()[1]).toBe('2PipYou<i>Duelist · Apex1:23.456');
    show(view('results', { kind: 'quick', results: RESULTS }));
    expect(text()).not.toContain('race this group again');
    // The keyboard guard in main.js knows these two, and Enter goes to the first.
    expect(buttons()).toEqual(['Find another race', 'Leave']);
    expect(document.activeElement).toBe($('#again'));
    expect($('#back-home').textContent).toBe('Leave');
  });

  it('says so when the player did not finish', () => {
    show(view('results', { kind: 'quick', results: { ...RESULTS, time: null, place: 3, laps: 1 } }));
    expect($('.result-time').textContent).toBe('Did not finish');
    expect(text()).toContain('Placed 3 / 3 · 1 lap');
    expect(text()).not.toContain('Finished 3');
  });

  it('tells a private group how to race again', () => {
    show(view('results', { kind: 'private', results: RESULTS }));
    expect(buttons()).toEqual(['New private room', 'Join with a code', 'Leave']);
    expect($('#again').textContent).toBe('New private room');
    expect(text()).toContain('To race this group again, one player makes a new room and shares its code.');
  });
});

describe('racing the same group again', () => {
  const after = (rematch, kind = 'private') => view('results', { kind, results: RESULTS, rematch });

  it('comes first while the hub offers it', () => {
    show(after({ state: 'open', text: '' }));
    expect(buttons()).toEqual(['Race again', 'New private room', 'Leave']);
    expect(document.activeElement).toBe($('#race-again'));
    expect(text()).not.toContain('makes a new room and shares its code');
  });

  it('says who asked, in a line that is read out, and never as markup', () => {
    show(after({ state: 'open', text: '' }, 'quick'));
    const line = $('.online-status[role="status"]');
    expect(patchOnlineScreen(root, after({ state: 'started', text: '<b>Rook</b> wants to race again.' }, 'quick'))).toBe(true);
    expect($('.online-status')).toBe(line);
    expect(line.textContent).toBe('<b>Rook</b> wants to race again.');
    expect(document.activeElement).toBe($('#race-again'));
  });

  it('cannot be pressed twice, and keeps the focus while it waits', () => {
    show(after({ state: 'open', text: '' }));
    $('#race-again').click();
    patchOnlineScreen(root, after({ state: 'asked', text: '' }));
    $('#race-again').click();
    expect(calls()).toEqual([['raceAgain']]);
    expect(text()).toContain('Getting the next race ready.');
    expect(document.activeElement).toBe($('#race-again'));
  });

  it('does not send the group to a new room while online racing is switched off', () => {
    show(after({ state: 'closed', text: 'Online racing is switched off right now.', off: true }));
    expect(text()).toContain('switched off');
    expect(text()).not.toContain('makes a new room');
  });

  it('goes back to the other ways on when it is no longer possible', () => {
    show(after({ state: 'open', text: '' }));
    patchOnlineScreen(root, after({ state: 'closed', text: 'This room has closed.' }));
    expect(buttons()).toEqual(['New private room', 'Join with a code', 'Leave']);
    expect(text()).toContain('This room has closed.');
    expect(root.contains(document.activeElement)).toBe(true);
  });

  it('tells the lobby of the next race what it waits for', () => {
    show(lobby({ room: { ...ROOM, again: true } }));
    // Not "or after a short wait": after the wait the race still needs everyone here to be ready.
    expect(text()).toContain('The race waits a short time for everyone from the last race. Then it starts when everyone here is ready.');
  });
});

describe('online.css', () => {
  const css = readFileSync('src/online/online.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

  it('sets no text under 13px, and the code field never under 16px', () => {
    // The smallest size a font can take: the first length of `font`, `font-size`, clamp() or max().
    const sizes = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)].flatMap(([, selector, body]) =>
      [...body.matchAll(/font(?:-size)?:[^;]*?(\d+(?:\.\d+)?)px/g)].map((m) => [selector.trim(), Number(m[1])]));
    expect(sizes.length).toBeGreaterThan(15);
    expect(sizes.filter(([, px]) => px < 13)).toEqual([]);
    const field = sizes.filter(([selector]) => selector === '.online-code input');
    expect(field.length).toBeGreaterThan(1);
    expect(field.filter(([, px]) => px < 16)).toEqual([]);
  });

  it('keeps controls at least 44px high at every size', () => {
    const heights = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)].flatMap(([, selector, body]) =>
      /button|setting-row|input/.test(selector) ? [...body.matchAll(/min-height:(\d+)px/g)].map((m) => Number(m[1])) : []);
    expect(heights.length).toBeGreaterThan(3);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
  });
});
