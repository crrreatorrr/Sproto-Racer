import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { onlineScreenHtml } from '../src/online/screens.js';

// The online screens at phone sizes. happy-dom lays nothing out, so like phone-layout.test.js this
// asks which rule wins for an element at a screen size. That everything fits with these rules was
// measured in Chrome at the four sizes below, with the longest names, messages and circuit.
const SHEETS = ['src/style.css', 'src/race-menus.css', 'src/touch.css', 'src/online/online.css'];
const SIDEWAYS = [{ name: '844x390', width: 844, height: 390 }, { name: '667x375', width: 667, height: 375 }];
const UPRIGHT = [{ name: '375x667', width: 375, height: 667 }, { name: '390x844', width: 390, height: 844 }];
const SIZES = [...SIDEWAYS, ...UPRIGHT];
// The first iPhone SE held sideways: room for the menu in two columns, but not for a list beside the lobby's buttons.
const SMALLEST = { name: '568x320', width: 568, height: 320 };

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
        const body = new Map(split(text.slice(open + 1, close - 1), ';').filter((line) => line.includes(':')).map((line) => {
          const colon = line.indexOf(':');
          return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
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
    orientation: value === (width >= height ? 'landscape' : 'portrait'), 'any-pointer': value === 'coarse', pointer: value === 'coarse',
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
const VIEW = {
  kind: 'private', message: { title: 'No connection', text: 'Try again.', action: 'retry' }, racer: { car: 'Apex', driver: 'Pip' }, playersOnline: 2,
  courses: [{ id: 'track01', name: 'Test Track 01' }], courseId: 'track01', codeText: '', seconds: 60, courseReady: true, saidReady: false, connection: 'ok', note: '',
  room: { code: 'ABC234', courseName: 'Test Track 01', laps: 3, seats: 6 }, players: [{ key: 'a', name: 'Pip', car: 'Apex', me: true }],
  results: { place: 1, racers: 1, time: '1:20.000', laps: 3, rows: [{ place: 1, name: 'Pip', car: 'Apex', time: '1:20.000', me: true }] },
};
/** Puts a screen in its panel, as showPanel in main.js does. */
function show(screen, more = {}) {
  const finished = screen === 'results';
  document.body.innerHTML = `<div id="overlay" data-panel="${finished ? 'finish' : 'online'}"${finished ? '' : ' class="timing"'}><section class="panel">${onlineScreenHtml({ ...VIEW, screen, ...more })}</section></div>`;
}
const one = (selector) => document.querySelector(selector);

describe('the online screens on a phone', () => {
  it.each(SIZES)('$name: every control is at least 44 pixels high', (screen) => {
    for (const name of ['checking', 'connecting', 'blocked', 'menu', 'create', 'code', 'searching', 'lobby', 'results', 'error']) {
      show(name);
      const controls = [...document.querySelectorAll('button,.setting-row,input')];
      expect(controls.length, name).toBeGreaterThan(0);
      for (const control of controls) expect(parseFloat(value(control, 'min-height', screen)), name + ' ' + control.textContent).toBeGreaterThanOrEqual(44);
    }
  });

  it.each(SIZES)('$name: the panel stays on the screen and scrolls inside itself', (screen) => {
    for (const name of ['menu', 'lobby', 'results']) {
      show(name);
      expect(value(one('.panel'), 'max-height', screen), name).toBe('calc(100dvh - var(--above) - var(--below))');
      expect(value(one('.panel'), 'overflow', screen), name).toBe('auto');
    }
    // A long circuit name is cut short. Without this it pushed Create room off a narrow panel.
    show('create');
    expect(value(one('.timing-rows'), 'grid-template-columns', screen)).toBe('minmax(0,1fr)');
  });

  it('shows the longest circuit name in the list on the narrowest phone', () => {
    const screen = { width: 320, height: 568 }, pixels = (raw) => parseFloat(raw);
    show('create');
    const side = pixels(value(one('.panel'), 'padding-inline', screen) ?? value(one('.panel'), 'padding', screen));
    // Inside the margin of the screen, the frame of the panel and the padding of the row.
    const row = screen.width - 16 - 12 - 2 * side - 22;
    // The mark of the focus, "Circuit" and the gaps take 76 pixels. "Seven Wonders Rally" is 141 wide, its frame and arrow 23.
    expect(141 + 23).toBeLessThanOrEqual(Math.min(row - 76, row * pixels(value(one('#online-course'), 'max-width', screen)) / 100));
  });

  it.each([SMALLEST, ...SIDEWAYS])('$name: the menu and the code stand in two columns, so the way back is in view', (screen) => {
    for (const name of ['menu', 'code']) {
      show(name);
      expect(value(one('.timing-rows'), 'grid-template-columns', screen), name).toBe('repeat(2,minmax(0,1fr))');
    }
    show('menu');
    expect(value(one('.online-racer'), 'flex-wrap', screen)).toBe('nowrap');
  });

  it.each([SMALLEST, ...SIZES, { name: '320x568', width: 320, height: 568 }])('$name: a message in the menu does not push the way back out of view', (screen) => {
    show('menu');
    expect(one('.online-message').textContent).not.toBe('');
    const rows = one('.timing-rows');
    expect(rows.contains(one('#cancel-panel'))).toBe(true);
    expect([value(rows, 'position', screen), value(rows, 'bottom', screen)]).toEqual(['sticky', '0']);
    show('menu', { message: null });
    expect(value(one('.timing-rows'), 'position', screen)).toBe(undefined);
  });

  it('keeps the buttons of the lobby and the results in view: beside the list, or stuck under it', () => {
    for (const name of ['lobby', 'results']) {
      show(name);
      for (const screen of [SMALLEST, ...UPRIGHT]) expect([value(one('.online-actions'), 'position', screen), value(one('.online-actions'), 'bottom', screen)], name).toEqual(['sticky', '0']);
      for (const screen of SIDEWAYS) {
        expect(value(one('.online-split'), 'display', screen), name).toBe('grid');
        expect(value(one('.online-people'), 'grid-column', screen), name).toBe('1');
      }
    }
  });

  /** The buttons of the results, row by row, from which of them take a whole row. */
  function buttonRows(count, screen) {
    show('results');
    const labels = ['Race again', 'New private room', 'Join with a code', 'Leave'];
    one('.online-actions').innerHTML = '<p class="online-status" role="status">Nova wants to race again.</p>'
      + [...labels.slice(0, count - 1), 'Leave'].map((label, i) => `<button type="button"${i ? '' : ' class="primary"'}>${label}</button>`).join('');
    expect(value(one('.online-status'), 'grid-column', screen)).toBe('1/-1');
    const rows = [];
    for (const button of document.querySelectorAll('.online-actions button')) {
      const wide = value(button, 'grid-column', screen) === '1/-1', last = rows.at(-1);
      if (!wide && last?.half === 1) { last.labels.push(button.textContent); last.half = 2; } else rows.push({ labels: [button.textContent], half: wide ? 0 : 1 });
    }
    expect(rows.filter(({ half }) => half === 1), count + ' buttons: one alone in half a row').toEqual([]);
    return rows.map((row) => row.labels.join(' | '));
  }
  it.each(SIZES)('$name: two, three or four buttons fill their rows under the results', (screen) => {
    expect(buttonRows(2, screen)).toEqual(['Race again', 'Leave']);
    expect(buttonRows(3, screen)).toEqual(['Race again', 'New private room | Leave']);
    // Sideways there is height for two rows.
    expect(buttonRows(4, screen)).toEqual(screen.width > screen.height
      ? ['Race again | New private room', 'Join with a code | Leave'] : ['Race again', 'New private room | Join with a code', 'Leave']);
  });

  it('explains the controller only while one is in use', () => {
    show('code');
    const [screen] = SIZES, line = one('#room-code-pad');
    expect(value(line, 'display', screen)).toBe('none');
    show('code');
    one('#overlay').toggleAttribute('data-pad', true);
    expect(value(one('#room-code-pad'), 'display', screen)).toBe(undefined);
  });
});
