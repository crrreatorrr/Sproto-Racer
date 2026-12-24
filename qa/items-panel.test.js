// needs hub-sdk 0.17.0
import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockHub } from '@metaverse/hub-sdk/mock';
import { bindItemsPanel, itemsPanelHtml, patchItemsPanel } from '../src/hub/items-panel.js';
import { createItemBook } from '../src/hub/items.js';
import { modalPadAction } from '../src/hub/portal.js';
import { visit } from '../tests/mock-visit.js';

const TRAIL = { id: 'hpos_speed_trail', name: 'Speed Trail', text: 'A speed trail behind your kart.' };
const PUP = { id: 'pet_kennel_pup', name: 'Kennel Pup', text: 'Rides in your kart.' };
const JAW = { id: 'pet_scrapjaw', name: 'Scrapjaw', text: 'Rides in your kart.' };
const ANCHOR = { id: 'marina_anchor', name: 'Marina Anchor', text: 'An anchor on your kart.', howTo: 'Clear stage 1, Tidebreak Marina, alone or online.' };
const slots = ({ trail = null, passenger = null, decal = null } = {}, owned = [[TRAIL], [PUP, JAW], []]) =>
  [['trail', trail], ['passenger', passenger], ['decal', decal]].map(([slot, chosen], i) => ({ slot, chosen, items: owned[i] }));
const view = (state, more = {}) => ({ state, ended: false, retrying: false, notice: null, slots: [], own: [], title: '', toEarn: [], ...more });
const ready = (worn, more = {}) => view('ready', { slots: slots(worn), toEarn: [ANCHOR], ...more });
const EMPTY = view('ready', { slots: slots({}, [[], [], []]), toEarn: [{ ...PUP, howTo: 'Free every dog in NOBU: Saviour Dog.' }, ANCHOR] });

let root, actions;
const $ = (selector) => root.querySelector(selector);
const pick = (slot, id = '') => $(`[data-slot="${slot}"][data-item="${id}"]`);
const buttons = () => [...root.querySelectorAll('button')];
const labels = () => buttons().map((button) => button.querySelector('b')?.textContent ?? button.textContent);
const line = (key) => $(`p[data-key="${key}"]`).textContent;
const calls = () => Object.entries(actions).flatMap(([name, fn]) => fn.mock.calls.map((args) => [name, ...args]));
function show(shown) {
  root.innerHTML = itemsPanelHtml(shown);
  bindItemsPanel(root, shown, actions);
}

beforeEach(() => {
  document.body.innerHTML = '<div id="overlay" class="timing" data-panel="items"><section class="panel"></section></div>';
  root = document.querySelector('.panel');
  actions = { wear: vi.fn(), signIn: vi.fn(), retry: vi.fn(), close: vi.fn() };
});

describe('every state of the Items panel', () => {
  it('says what is the matter, and offers what helps', () => {
    const cases = [
      [view('signin'), 'Sign in to wear items from other games on your kart.', ['Sign in', 'Close']],
      [view('signin', { ended: true }), 'Sign in again to change your items.', ['Sign in', 'Close']],
      [view('unsupported'), 'This hub does not have items yet.', ['Close']],
      [view('loading'), 'Loading your items.', ['Close']],
      [view('loading', { retrying: true }), 'Loading your items.', ['Loading', 'Close']],
      [view('failed'), 'Your items could not be loaded.', ['Try again', 'Close']],
      [EMPTY, 'You have no items for your kart yet.', ['Close']],
      [ready(), 'Items from other games, on your own kart. Only you see them.', ['None', 'Speed Trail', 'None', 'Kennel Pup', 'Scrapjaw', 'None', 'Close']],
    ];
    for (const [shown, text, offered] of cases) {
      show(shown);
      expect($('#panel-title').textContent).toBe('Items');
      expect(line('status')).toBe(text);
      expect(labels(), text).toEqual(offered);
      expect(line('notice')).toBe('');
      // Buttons only: a controller cannot reach anything else, and does not see a disabled one.
      expect(root.querySelector('a,input,select,[disabled]')).toBe(null);
    }
  });

  it('names a refusal in plain words', () => {
    const cases = {
      not_owned: 'You do not have Scrapjaw any more.', bad_slot: 'Scrapjaw cannot be worn here.', unsaved: 'The hub did not save this. Try again.',
      stale_seq: 'Your items were changed on another page. This is what you wear now.', something_new: 'The hub did not save this. Try again.',
    };
    for (const [reason, text] of Object.entries(cases)) {
      show(ready({}, { notice: { reason, name: 'Scrapjaw' } }));
      expect([line('notice'), $('[role="alert"]').textContent, $('#items-retry')]).toEqual([text, text, null]);
    }
    show(ready({}, { notice: { reason: 'old', name: '' } }));
    expect([line('notice'), $('#items-retry').textContent]).toEqual(['Your items could not be loaded again. This is the last list.', 'Try again']);
  });

  it('marks what is worn in each slot, and says what can still be earned and how', () => {
    show(ready({ passenger: JAW.id }));
    expect(buttons().filter((button) => button.getAttribute('aria-pressed') === 'true')).toEqual([pick('trail'), pick('passenger', JAW.id), pick('decal')]);
    expect(buttons().filter((button) => button.getAttribute('aria-pressed') === 'false')).toHaveLength(3);
    expect([...root.querySelectorAll('[role="group"]')].map((group) => document.getElementById(group.getAttribute('aria-labelledby')).textContent)).toEqual(['Trail', 'Passenger', 'Decal']);
    expect(pick('trail', TRAIL.id).querySelector('small').textContent).toBe(TRAIL.text);
    expect([...$('.items-list li').children].map((part) => part.textContent)).toEqual([ANCHOR.name, ANCHOR.howTo, ANCHOR.text]);
    show(ready({}, { toEarn: [] }));
    expect($('.items-list')).toBe(null);
  });

  it('names the title and what this game itself has given, with nothing to press there', () => {
    const presses = (show(ready()), labels());
    expect(root.textContent).not.toMatch(/title/i);
    show(ready({}, { title: 'Duelist', own: [{ id: 'racer_racing_stripes', name: 'Racing Stripes', text: 'Use it in HPOS10I.' }] }));
    expect(line('title')).toBe('Your title: Duelist. Titles are chosen in the plaza.');
    const own = $('[data-key="own"]');
    expect(own.querySelector('h3').textContent).toBe('From Sproto Racer');
    expect([...own.querySelector('li').children].map((part) => part.textContent)).toEqual(['Racing Stripes', 'Use it in HPOS10I.']);
    expect(labels()).toEqual(presses);
    show(ready({}, { title: '<i>x</i>' }));
    expect(root.querySelector('i')).toBe(null);
  });

  it('shows text from the hub as text', () => {
    const evil = '<img src=x onerror="alert(1)">\'&';
    const item = { id: '"><i>', name: evil, text: evil, howTo: evil };
    show(ready({ trail: item.id }, { slots: slots({ trail: item.id }, [[item], [], []]), toEarn: [item], notice: { reason: 'not_owned', name: evil } }));
    expect(root.querySelector('img,i')).toBe(null);
    expect(buttons()[1].querySelector('b').textContent).toBe(evil);
    expect($('.items-list li b').textContent).toBe(evil);
    expect(line('notice')).toContain(evil);
    buttons()[1].click();
    expect(calls()).toEqual([['wear', 'trail', item.id]]);
  });

  it('takes the heading of the other panels', () => {
    expect(itemsPanelHtml(view('loading'), { heading: (title) => `<h2 id="panel-title">${title}<i>///</i></h2><p class="race-context">Paddock</p>` }))
      .toMatch(/^<h2 id="panel-title">Items<i>\/\/\/<\/i><\/h2><p class="race-context">Paddock<\/p><div class="items-screen"/);
  });
});

describe('presses', () => {
  it('make one call each', () => {
    show(ready({ passenger: JAW.id }));
    pick('passenger', PUP.id).querySelector('small').click();
    pick('passenger').click();
    $('#items-close').click();
    show(view('signin'));
    $('#items-signin').click();
    show(view('failed'));
    $('#items-retry').click();
    expect(calls()).toEqual([['wear', 'passenger', PUP.id], ['wear', 'passenger', null], ['signIn'], ['retry'], ['close']]);
  });

  it('do nothing on the button that is loading already', () => {
    show(view('loading', { retrying: true }));
    expect($('#items-retry').getAttribute('aria-disabled')).toBe('true');
    $('#items-retry').click();
    expect(calls()).toEqual([]);
  });

  it('work by controller alone: down through every button, and A', () => {
    show(ready());
    const seen = [];
    for (let i = 0; i < buttons().length; i += 1) {
      const list = buttons(), index = list.indexOf(document.activeElement);
      seen.push(document.activeElement.id || document.activeElement.dataset.key);
      const go = (edges) => modalPadAction({ modal: 'items', edges, index, count: list.length, tagName: document.activeElement.tagName });
      expect(go([true])).toEqual({ type: 'click' });
      list[go([false, false, false, true]).index].focus();
    }
    expect(seen).toEqual(['trail:', 'trail:hpos_speed_trail', 'passenger:', 'passenger:pet_kennel_pup', 'passenger:pet_scrapjaw', 'decal:', 'items-close']);
  });
});

describe('the focus', () => {
  it('starts at what the player most likely wants', () => {
    for (const [shown, start] of [
      [view('signin'), '#items-signin'], [view('failed'), '#items-retry'], [view('loading'), '#items-close'], [EMPTY, '#items-close'],
      // What is worn already: A or Enter there changes nothing.
      [ready({ trail: TRAIL.id }), '[data-slot="trail"][data-item="hpos_speed_trail"]'],
    ]) {
      show(shown);
      expect(document.activeElement).toBe($(start));
    }
  });

  it('and every element stay the same when the choice changes', () => {
    show(ready());
    const before = [...root.querySelectorAll('*')], pressed = pick('passenger', JAW.id);
    pressed.focus();
    const focused = vi.fn();
    root.addEventListener('focusin', focused);
    expect(patchItemsPanel(root, ready({ passenger: JAW.id }))).toBe(true);
    expect([...root.querySelectorAll('*')]).toEqual(before);
    expect([document.activeElement, pressed.getAttribute('aria-pressed'), pick('passenger').getAttribute('aria-pressed')]).toEqual([pressed, 'true', 'false']);
    // No sound for a focus that did not move (src/audio/ui-sounds.js).
    expect(focused).not.toHaveBeenCalled();
  });

  it('stays on Close when the list arrives, and the new buttons work', () => {
    show(view('loading'));
    const close = $('#items-close');
    expect(patchItemsPanel(root, ready())).toBe(true);
    expect(document.activeElement).toBe(close);
    expect(root.innerHTML).toBe(itemsPanelHtml(ready()));
    pick('trail', TRAIL.id).click();
    expect(calls()).toEqual([['wear', 'trail', TRAIL.id]]);
  });

  it('stays on Try again while it loads, and then goes where a press changes nothing', () => {
    show(view('failed'));
    const retry = $('#items-retry');
    patchItemsPanel(root, view('loading', { retrying: true }));
    expect(document.activeElement).toBe(retry);
    patchItemsPanel(root, ready({ trail: TRAIL.id }));
    expect(document.activeElement).toBe(pick('trail', TRAIL.id));
  });

  it('goes to what is worn in the same slot when its item is gone, and never to Sign in', () => {
    show(ready());
    pick('passenger', JAW.id).focus();
    patchItemsPanel(root, ready({ passenger: PUP.id }, { slots: slots({ passenger: PUP.id }, [[TRAIL], [PUP], []]) }));
    expect(document.activeElement).toBe(pick('passenger', PUP.id));
    patchItemsPanel(root, view('signin', { ended: true }));
    expect(document.activeElement).toBe($('#items-close'));
  });

  it('is not taken from the rest of the page', () => {
    show(ready());
    document.body.insertAdjacentHTML('beforeend', '<button id="elsewhere"></button>');
    document.getElementById('elsewhere').focus();
    patchItemsPanel(root, view('failed'));
    expect(document.activeElement.id).toBe('elsewhere');
  });

  it('every state can be patched into every other one', () => {
    const all = [view('signin'), view('unsupported'), view('loading'), view('failed'), EMPTY, ready(), ready({ trail: TRAIL.id }, { notice: { reason: 'old', name: '' } })];
    for (const from of all) {
      for (const to of all) {
        show(from);
        patchItemsPanel(root, to);
        expect(root.innerHTML).toBe(itemsPanelHtml(to));
      }
    }
    root.innerHTML = '';
    expect(patchItemsPanel(root, ready())).toBe(false);
  });
});

it('the panel, the item list and the hub work together', async () => {
  const hub = createMockHub(), book = createItemBook({ ownToEarn: () => false });
  for (const id of [TRAIL.id, PUP.id, JAW.id]) hub.player().give(id);
  book.follow((await visit(hub)).link);
  actions.wear.mockImplementation((slot, id) => book.wear(slot, id));
  show(book.view());
  book.subscribe(() => patchItemsPanel(root, book.view()));
  await book.open();
  expect(root.innerHTML).toBe(itemsPanelHtml(ready()));
  hub.fail('loadout.equip', 'offline');
  pick('passenger', JAW.id).focus();
  pick('passenger', JAW.id).click();
  expect(pick('passenger', JAW.id).getAttribute('aria-pressed')).toBe('true');
  await vi.waitFor(() => expect(line('notice')).toBe('The hub did not save this. Try again.'));
  expect(pick('passenger').getAttribute('aria-pressed')).toBe('true');
  pick('passenger', JAW.id).click();
  expect(line('notice')).toBe('');
  await vi.waitFor(() => expect(hub.calls('loadout.equip')).toHaveLength(2));
  expect([pick('passenger', JAW.id).getAttribute('aria-pressed'), document.activeElement]).toEqual(['true', pick('passenger', JAW.id)]);
});

// happy-dom lays nothing out, so like online-layout.test.js this asks which rule wins for an element at
// a screen size.
describe('the panel on a phone', () => {
  const SHEETS = ['src/style.css', 'src/race-menus.css', 'src/touch.css', 'src/hub/items.css'];
  const UPRIGHT = [{ name: '320x568', width: 320, height: 568 }, { name: '390x844', width: 390, height: 844 }];
  const SIDEWAYS = [{ name: '568x320', width: 568, height: 320 }, { name: '667x331', width: 667, height: 331 }, { name: '844x390', width: 844, height: 390 }];
  const TABLET = [{ name: '1024x768', width: 1024, height: 768 }];
  const PHONES = [...UPRIGHT, ...SIDEWAYS];

  /** Splits at a separator that is not inside brackets. */
  function split(text, separator) {
    const parts = [''];
    let depth = 0;
    for (const char of text) {
      if ('(['.includes(char)) depth += 1;
      if (')]'.includes(char)) depth -= 1;
      if (char === separator && !depth) parts.push(''); else parts[parts.length - 1] += char;
    }
    return parts;
  }
  /** [ids, classes, tags] as one number. The parts inside :is(), :not() and :has() count as their heaviest. */
  function weigh(selector) {
    let sum = 0;
    const plain = selector.replace(/:(is|not|has|where)\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g, (_, kind, inside) => {
      if (kind !== 'where') sum += Math.max(...split(inside, ',').map(weigh));
      return '';
    });
    const count = (pattern) => plain.match(pattern)?.length ?? 0;
    return sum + 10000 * count(/#[\w-]+/g) + 100 * count(/\.[\w-]+|\[[^\]]*\]|(?<!:):(?!:)[\w-]+/g) + count(/(?:^|[\s>+~])[a-z][\w-]*/g);
  }
  function parse(css) {
    const rules = [], text = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^@import[^;]*;/gm, '');
    const read = (start, stop, media) => {
      for (let at = start; at < stop;) {
        const open = text.indexOf('{', at);
        if (open < 0 || open >= stop) return;
        let close = open, depth = 0;
        do { if (text[close] === '{') depth += 1; else if (text[close] === '}') depth -= 1; close += 1; } while (depth);
        const head = text.slice(at, open).trim();
        if (head.startsWith('@media')) read(open + 1, close - 1, [...media, head.slice(6)]);
        else if (!head.startsWith('@')) {
          const body = new Map(split(text.slice(open + 1, close - 1), ';').filter((row) => row.includes(':')).map((row) => {
            const colon = row.indexOf(':');
            return [row.slice(0, colon).trim(), row.slice(colon + 1).trim()];
          }));
          for (const selector of split(head, ',')) rules.push({ selector: selector.trim(), weight: weigh(selector), media, body });
        }
        at = close;
      }
    };
    read(0, text.length, []);
    return rules;
  }
  const applies = (media, { width, height }) => media.every((list) => split(list, ',').some((query) =>
    [...query.matchAll(/\(\s*([\w-]+)\s*:\s*([^)]+?)\s*\)/g)].every(([, name, value]) => ({
      'max-width': width <= parseFloat(value), 'min-width': width >= parseFloat(value),
      'max-height': height <= parseFloat(value), 'min-height': height >= parseFloat(value),
      // As on a tablet that calls itself a computer: the rules for fingers do not help there.
      orientation: value === (width >= height ? 'landscape' : 'portrait'), 'any-pointer': false, pointer: false,
    })[name] ?? false)));
  let rules;
  beforeAll(() => { rules = SHEETS.flatMap((path) => parse(readFileSync(path, 'utf8'))); });
  /** The winning value of `name` for `element`, as written, or undefined. */
  function value(element, name, screen) {
    let best;
    for (const rule of rules) {
      if (!rule.body.has(name) || !applies(rule.media, screen) || /::|:(hover|focus|active|disabled|focus-within|focus-visible)\b/.test(rule.selector)) continue;
      if (!(rule.weight >= (best?.weight ?? 0)) || !element.matches(rule.selector)) continue;
      best = { weight: rule.weight, raw: rule.body.get(name) };
    }
    return best?.raw;
  }

  it.each([...PHONES, ...TABLET])('$name: every button is at least 44 pixels high, whatever the panel is called', (screen) => {
    for (const cls of ['timing', '']) {
      for (const shown of [view('signin'), view('failed'), ready({ trail: TRAIL.id })]) {
        document.body.innerHTML = `<div id="overlay" class="${cls}" data-panel="hub-items"><section class="panel">${itemsPanelHtml(shown)}</section></div>`;
        const found = [...document.querySelectorAll('button')];
        expect(found.length).toBeGreaterThan(1);
        for (const button of found) expect(parseFloat(value(button, 'min-height', screen)), button.textContent).toBeGreaterThanOrEqual(44);
      }
    }
  });

  it.each([...PHONES, ...TABLET])('$name: the panel stays on the screen, scrolls inside itself, and never sideways', (screen) => {
    show(ready());
    expect(value(root, 'max-height', screen)).toBe('calc(100dvh - var(--above) - var(--below))');
    expect(value(root, 'overflow', screen)).toBe('hidden auto');
    expect(value($('.items-screen'), 'overflow-wrap', screen)).toBe('anywhere');
    for (const grid of [$('.items-slots'), $('.timing-rows')]) expect(value(grid, 'grid-template-columns', screen)).toContain('minmax(0,1fr)');
    // As wide as a finger needs, but never wider than the panel.
    for (const grid of [$('.items-choices'), $('.items-list ul')]) expect(value(grid, 'grid-template-columns', screen)).toContain('min(100%,190px)');
  });

  it.each(SIDEWAYS)('$name: the three slots stand side by side', (screen) => {
    show(ready());
    expect(value($('.items-slots'), 'grid-template-columns', screen)).toBe('repeat(3,minmax(0,1fr))');
  });

  it.each(PHONES)('$name: nothing to read is under 13 pixels', (screen) => {
    show(ready());
    for (const element of [...root.querySelectorAll('p,small,h3,.items-choices b,.items-list li')]) {
      const size = value(element, 'font-size', screen) ?? value(element, 'font', screen).match(/(\d+)px/)[1];
      expect(parseFloat(size), element.textContent).toBeGreaterThanOrEqual(13);
    }
  });
});
