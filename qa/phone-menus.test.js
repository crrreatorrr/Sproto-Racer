// @vitest-environment-options { "url": "http://127.0.0.1:5320/?mute=1&quality=low&shadows=off" }
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { $, dismissStory, leavePage, overlay, preparePage, startRace, step } from './page-stand-ins.js';
import { DESKTOP, SIDEWAYS, SMALLEST, TABLET, UPRIGHT, fontSize, loadStyles, pixels, px, split, value } from './phone-styles.js';

// The menus of the real page (src/main.js) at phone sizes: the way back is in reach without a swipe,
// and no value is cut off. Nothing is laid out here, so this adds up what the stylesheets say. The
// widths of the texts, of a list's own arrow and of the mark on a focused row were measured in Chrome.

vi.mock('three', async (importOriginal) => (await import('./page-stand-ins.js')).withFakeRenderer(await importOriginal()));

const SHEETS = ['src/audio/volume-ui.css', 'src/controller.css', 'src/style.css', 'src/race-menus.css', 'src/touch.css', 'src/online/online.css', 'src/hub/items.css', 'src/trip-card.css'];
const LYING = [SMALLEST, ...SIDEWAYS];
const PHONES = [...LYING, ...UPRIGHT];
const one = (selector) => document.querySelector(selector);
const raw = (element, names, screen) => value(element, [names].flat(), screen)?.raw;

beforeAll(async () => {
  loadStyles(SHEETS);
  preparePage();
  localStorage.clear();
  // A phone: Settings has its "Automatic acceleration" row, and the help is about thumbs.
  const real = window.matchMedia?.bind(window);
  vi.stubGlobal('matchMedia', (query) => (/coarse/.test(query) ? { matches: true, media: query, addEventListener() {}, removeEventListener() {} } : real(query)));
  // happy-dom has no `new Option`, which Controller setup fills its lists with.
  vi.stubGlobal('Option', function Option(text, option) { return Object.assign(document.createElement('option'), { textContent: text, value: option }); });
  await import('../src/main.js');
  dismissStory();
  // A test drive has every panel: its tools, the help and Settings from the pause menu.
  startRace('test');
  $('apply-test').click();
  step(2);
});
afterAll(leavePage);

/** Opens a panel of the page and leaves it open. */
const pause = (then) => { $('pause').click(); $(then).click(); };
const OPEN = {
  settings: () => pause('pause-settings'),
  items: () => $('open-items').click(),
  tools: () => pause('panel-tools'),
  driving: () => pause('driving-help'),
};
const BACK = { settings: 'graphics-done', items: 'items-close', tools: 'cancel-panel', driving: 'driving-back' };
/** Out of every panel, wherever a test left off. */
function close() {
  document.querySelector('dialog[open] .ctrl-done')?.click();
  for (let i = 0; i < 6 && !$('overlay').hidden; i += 1) {
    const back = ['graphics-done', 'items-close', 'driving-back', 'cancel-panel', 'resume'].map($).find(Boolean);
    if (!back) break;
    back.click();
  }
}

/** The left and right padding of an element together. */
function sides(element, screen) {
  const found = value(element, ['padding', 'padding-inline'], screen);
  if (!found) return 0;
  const parts = split(found.raw, ' ').map((part) => pixels(part, screen));
  if (found.name === 'padding-inline') return parts[0] + (parts[1] ?? parts[0]);
  const right = parts[1] ?? parts[0];
  return right + (parts[3] ?? right);
}
/** The width there is inside the open panel, whose frame is `frame` pixels thick. */
function inside(screen, frame) {
  const around = screen.width - sides($('overlay'), screen), panel = one('#overlay .panel');
  return Math.min(px(panel, 'width', screen, around), around) - 2 * frame - sides(panel, screen);
}
/** The columns of a grid `width` pixels wide. */
function columns(text, width, gap, screen) {
  const all = text.replace(/repeat\((\d+),(.+)\)$/, (_, times, track) => Array(+times).fill(track).join(' '));
  const tracks = split(all.trim(), ' ').map((track) => {
    const [, low = '0px', high = track] = track.match(/^minmax\((.+),(.+)\)$/) ?? [];
    return { low: pixels(low, screen), share: /fr$/.test(high) ? parseFloat(high) : 0, size: /fr$/.test(high) ? 0 : pixels(high, screen) };
  });
  let free = width - gap * (tracks.length - 1) - tracks.reduce((sum, { size }) => sum + size, 0);
  const open = new Set(tracks.filter(({ share }) => share));
  for (let again = true; again;) {
    again = false;
    const shares = [...open].reduce((sum, { share }) => sum + share, 0);
    for (const track of open) {
      track.size = free * track.share / shares;
      if (track.size < track.low) { track.size = track.low; free -= track.low; open.delete(track); again = true; break; }
    }
  }
  return tracks.map(({ size }) => size);
}

describe('the way back in the long panels of a phone', () => {
  it.each(Object.keys(BACK))('%s: it stays at the lower edge while the list scrolls', (name) => {
    close();
    OPEN[name]();
    expect(overlay()).toBe(name);
    const back = $(BACK[name]), panel = one('#overlay .panel');
    for (const screen of PHONES) {
      let bar = back;
      while (bar !== panel && raw(bar, 'position', screen) !== 'sticky') bar = bar.parentElement;
      expect(bar, `${screen.name}: nothing holds it in view`).not.toBe(panel);
      expect(px(bar, 'bottom', screen), screen.name).toBeLessThanOrEqual(0);
      // What holds it has to be as long as the list. In a grid that is only its own cell.
      const list = bar.parentElement;
      if (list !== panel) {
        expect(raw(list, 'display', screen), screen.name).toBe('flex');
        expect([raw(list, 'flex-direction', screen), raw(list, 'flex-wrap', screen)], `${screen.name}: all rows side by side`).not.toEqual([undefined, undefined]);
      }
      for (const control of panel.querySelectorAll('button,select,input')) expect(list.contains(control), `${screen.name}: ${control.id}`).toBe(true);
      // The list passes behind it, and does not show through.
      expect(raw(bar, 'background', screen), screen.name).toMatch(/^(#[\da-f]{3,6}|var\(--bg\))$/);
      // Nor does it in the edge of the panel below, which the shadow covers.
      const edge = split(raw(panel, 'padding', screen), ' '), below = pixels(edge[2] ?? edge[0], screen);
      if (px(bar, 'bottom', screen) === 0) {
        expect(raw(bar, 'box-shadow', screen), screen.name).toMatch(new RegExp(`^0 44px ${raw(bar, 'background', screen)}\\b`));
        expect(below, screen.name).toBeLessThanOrEqual(44);
      } else expect([px(bar, 'bottom', screen), px(bar, 'padding-bottom', screen) ?? pixels(split(raw(bar, 'padding', screen), ' ')[2], screen)], screen.name).toEqual([-below, below]);
      // The list fades out above it, which shows that there is more, in a colour nobody sees where the list ends.
      const ground = raw(bar, 'background', screen);
      expect(raw(bar, 'box-shadow', screen), screen.name).toMatch(new RegExp(`(^|,)0 -12px 12px -2px ${ground}$`));
      if (name === 'settings') expect(px(bar, 'margin-top', screen), `${screen.name}: the last row is clear of the fade`).toBeGreaterThanOrEqual(12);
      // A row that gets the focus stops above the fade.
      const tall = (LYING.includes(screen) ? { settings: 53, driving: 48, items: 101, tools: 59 } : { settings: 57, driving: 101, items: 109, tools: 123 })[name];
      expect(px(panel, 'scroll-padding-bottom', screen) ?? 0, screen.name).toBeGreaterThanOrEqual(tall + below + 16);
    }
    close();
  });

  it.each([...TABLET, ...DESKTOP])('$name: the panels look as they always did', (screen) => {
    for (const name of Object.keys(BACK)) {
      close();
      OPEN[name]();
      for (let at = $(BACK[name]); at !== $('overlay'); at = at.parentElement) expect(raw(at, 'position', screen), name).not.toBe('sticky');
    }
    close();
    OPEN.settings();
    expect(raw(one('#overlay .timing-rows'), 'display', screen)).toBe('grid');
    // Low and wide, its rows stand in two columns, and the note under one of them takes both.
    if (screen.height < 520) expect(raw(one('.setting-note'), 'grid-column', screen)).toBe('1/-1');
    expect(raw(one('.volume-row'), 'margin', screen)).toBe('13px 0');
    expect(raw(one('.driver-tag'), 'bottom', screen)).not.toBe('auto');
    close();
    OPEN.tools();
    expect([raw(one('#overlay .panel-actions'), 'padding', screen), raw(one('#overlay .panel-actions'), ['margin-top', 'margin'], screen)]).toEqual([undefined, '20px']);
    expect([raw(one('#overlay .panel'), 'width', screen), fontSize(one('#overlay h2'), screen)]).toEqual(['min(470px,100%)', 43]);
    // The letters of the lists change for fingers on a phone only.
    for (const each of [screen, { width: 640, height: 900, mouse: true }]) expect(raw($('sector-choice'), ['font', 'font-family'], each)).not.toMatch(/--display/);
    close();
  });

  it.each(PHONES)('$name: Settings gives the way back a whole row, and the others half of one sideways', (screen) => {
    close();
    OPEN.settings();
    const share = (id) => raw($(id).closest('.timing-rows > *'), ['flex', 'flex-basis'], screen).replace(/^\d \d /, '');
    expect([share('graphics-done'), share('vol-music')]).toEqual(['100%', LYING.includes(screen) ? 'calc(50% - 9px)' : '100%']);
    close();
  });

  it.each(LYING)('$name: Settings shows that more rows follow the first two', (screen) => {
    close();
    OPEN.settings();
    const [top, , bottom = top] = split(raw($('overlay'), 'padding', screen), ' ').map((part) => pixels(part, screen)), [pad] = split(raw(one('#overlay .panel'), 'padding', screen), ' ');
    const height = Math.min(screen.height * 0.96, screen.height - top - bottom), row = one('#overlay .volume-row');
    const apart = 2 * pixels(split(raw(row, 'margin', screen) ?? '0', ' ')[0], screen);
    // The frame, the title with the circuit under it, and two rows, 56 high for a slider. The bar is 46 high.
    const third = 6 + pixels(pad, screen) + 60 + 2 * (56 + apart + 2) + apart / 2;
    expect(third + 15).toBeLessThanOrEqual(height - 6 - pixels(pad, screen) - 46);
    close();
  });

  it.each(LYING)('$name: Test Drive shows that more lists follow the first', (screen) => {
    close();
    OPEN.tools();
    const panel = one('#overlay .panel'), pad = (element) => split(raw(element, 'padding', screen), ' ').map((part) => pixels(part, screen));
    const margin = (element, side) => px(element, `margin-${side}`, screen) ?? pixels(split(raw(element, 'margin', screen) ?? '13px', ' ').at(side === 'top' ? 0 : -1), screen);
    const [above, , below] = pad($('overlay')), height = Math.min(screen.height * 0.94, screen.height - above - below);
    // "Test Track 01 · Choose a repeatable start. …" is 434 pixels long. A list is 46 high, with 24 for the label above it.
    const text = one('#overlay .panel > p'), first = $('sector-choice').closest('label'), lines = inside(screen, 1) >= 434 ? 1 : 2;
    const second = 1 + pad(panel)[0] + 0.95 * fontSize(one('#overlay h2'), screen) + margin(one('#overlay h2'), 'bottom') + 20 * lines
      + Math.max(margin(text, 'bottom'), margin(first, 'top')) + 24 + 46 + margin(first, 'top') + 24;
    const [top, , bottom = top] = pad(one('#overlay .panel-actions'));
    expect(split(raw(one('#overlay .panel-actions'), 'grid-template-columns', screen), ' ')).toHaveLength(2);
    expect(second + 15).toBeLessThanOrEqual(height - 1 - top - 49 - bottom);
    close();
  });

  it.each(Object.keys(BACK))('%s: an arrow above the way back shows that more follows, until the end is reached', async (name) => {
    close();
    const panel = one('#overlay .panel'), sizes = { scrollHeight: 500, clientHeight: 300 };
    for (const size of Object.keys(sizes)) Object.defineProperty(panel, size, { configurable: true, get: () => sizes[size] });
    const later = () => new Promise((done) => { setTimeout(done); });
    const arrow = (screen) => {
      let bar = $(BACK[name]);
      while (bar !== panel && raw(bar, 'position', screen) !== 'sticky') bar = bar.parentElement;
      if (bar === panel) return false;
      // happy-dom remembers which rules matched an element until one of its own attributes changes.
      bar.toggleAttribute('data-read');
      const found = value(bar, ['top'], screen, '::after');
      return value(bar, ['content'], screen, '::after')?.raw === "''" && pixels(found.raw, screen) < 0;
    };
    OPEN[name]();
    await later();
    for (const screen of PHONES) expect(arrow(screen), screen.name).toBe(true);
    // A tap on it reaches the row it stands on.
    const held = name === 'settings' ? $(BACK[name]) : $(BACK[name]).parentElement;
    expect(value(held, ['pointer-events'], SMALLEST, '::after')?.raw).toBe('none');
    for (const screen of [...TABLET, ...DESKTOP]) expect(arrow(screen), screen.name).toBe(false);
    panel.scrollTop = 200;
    panel.dispatchEvent(new Event('scroll'));
    for (const screen of PHONES) expect(arrow(screen), `${screen.name}, at the end`).toBe(false);
    // The list grows while it is open, as Items does when the hub answers.
    sizes.scrollHeight = 700;
    panel.append(document.createElement('p'));
    await later();
    expect(arrow(SMALLEST), 'more rows').toBe(true);
    // So it does when a hidden row shows, such as the note under Graphics quality.
    sizes.scrollHeight = 500;
    panel.lastElementChild.hidden = true;
    await later();
    expect(arrow(SMALLEST), 'a row less').toBe(false);
    // A phone that is turned has room for all of it.
    sizes.clientHeight = 700;
    panel.scrollTop = 0;
    window.dispatchEvent(new Event('resize'));
    expect(arrow(SMALLEST), 'turned').toBe(false);
    for (const size of Object.keys(sizes)) delete panel[size];
    close();
  });

  it('opens every panel at its top, wherever the one before was left', () => {
    close();
    const panel = one('#overlay .panel');
    OPEN.settings();
    panel.scrollTop = 300;
    close();
    OPEN.items();
    expect(panel.scrollTop).toBe(0);
    close();
  });
});

describe('the end of a race', () => {
  /** The account line of the finish panel, when something went wrong. */
  function line(screen, read) {
    close();
    const panel = one('#overlay .panel'), text = document.createElement('p');
    const was = $('overlay').dataset.panel;
    $('overlay').dataset.panel = 'finish';
    $('overlay').classList.remove('timing');
    text.className = 'hub-line';
    text.dataset.trouble = 'true';
    panel.replaceChildren(text);
    try { return read(text); } finally { text.remove(); $('overlay').dataset.panel = was; }
  }
  it.each(LYING)('$name: the account line takes one row, so that the race time stands above the buttons', (screen) => {
    line(screen, (text) => {
      expect(raw(text, 'white-space', screen)).toBe('nowrap');
      expect(raw(text, ['font', 'font-family'], screen)).toMatch(/var\(--display\)/);
      expect(raw(text, 'letter-spacing', screen)).toBe('0');
      const size = fontSize(text, screen), room = inside(screen, 1);
      expect(size).toBeGreaterThanOrEqual(13);
      // In times the font size: "Not signed in · this browser does not keep progress", whole ...
      expect(18.2 * size).toBeLessThanOrEqual(room);
      // ... and of the longest line the part that says what went wrong, "Hub sign-in link expired or already used", with room to spare.
      expect(27.1 * size).toBeLessThanOrEqual(room);
    });
  });
  it.each([...UPRIGHT, ...TABLET, ...DESKTOP])('$name: there is room for all of it', (screen) => {
    line(screen, (text) => {
      expect(raw(text, 'white-space', screen)).toBe('normal');
      expect(raw(text, ['font', 'font-family'], screen)).toMatch(/var\(--mono\)/);
    });
  });
});

describe('the card of the party’s trip at the top', () => {
  const ROOM_SCREENS = [...PHONES, ...TABLET, ...DESKTOP];
  // What main.js sets while the card shows: here a card of two lines.
  const under = (element, names, screen) => pixels(raw(element, names, screen).replace(/var\(--trip,0px\)/g, '101px'), screen);
  it.each(ROOM_SCREENS)('$name: every screen of the menu ends where the page ends, and starts below it', (screen) => {
    expect(raw($('lobby'), 'padding', screen)).toBe('var(--trip,0px) 0 0');
    for (const part of ['.start-line', '.mode-section']) expect(under(one(part), 'min-height', screen), part).toBe(screen.height - 101);
    const setup = raw(one('.race-setup'), 'height', screen) ? 'height' : 'min-height';
    expect(under(one('.race-setup'), setup, screen)).toBe(screen.height - 101);
    $('lobby').dataset.view = 'main';
    expect(under(one('#lobby .paddock-info'), 'top', screen)).toBeGreaterThanOrEqual(101 + 12);
    expect(raw($('overlay'), 'inset', screen)).toBe('var(--trip,0px) 0 0');
  });

  it.each(ROOM_SCREENS)('$name: an open panel is as much shorter as the card is high', (screen) => {
    const panel = document.createElement('section');
    panel.className = 'panel';
    $('overlay').append(panel);
    const timing = $('overlay').classList.contains('timing');
    $('overlay').classList.remove('timing');
    const height = under(panel, 'max-height', screen);
    $('overlay').classList.toggle('timing', timing);
    panel.remove();
    expect(height).toBeCloseTo(0.94 * screen.height - 101);
  });

  it.each(ROOM_SCREENS)('$name: both buttons are as high as a fingertip', (screen) => {
    expect(px($('trip-go'), 'min-height', screen)).toBeGreaterThanOrEqual(44);
    expect(px($('trip-stay'), 'min-height', screen)).toBeGreaterThanOrEqual(44);
    expect(Number(raw($('trip-card'), 'z-index', screen))).toBeGreaterThan(Number(raw($('overlay'), 'z-index', screen)));
  });
});

describe('the screens before a race on a phone held sideways', () => {
  it.each(LYING)('$name: the circuits scroll between the title and the way back', (screen) => {
    expect([raw(one('.race-setup'), 'height', screen), raw(one('.race-setup'), 'min-height', screen)]).toEqual(['calc(100svh - var(--trip,0px))', '0']);
    expect([raw($('circuits'), 'overflow-y', screen), raw($('circuits'), 'min-height', screen)]).toEqual(['auto', '0']);
    expect($('circuits').contains($('circuits-back'))).toBe(false);
  });

  it.each(PHONES)('$name: the garage starts below the notch', (screen) => {
    const lobby = $('lobby'), opened = lobby.classList.contains('garage-open');
    lobby.classList.add('garage-open');
    const top = value(lobby, ['padding', 'padding-block'], screen);
    lobby.classList.toggle('garage-open', opened);
    expect(pixels(split(top.raw, ' ')[0], screen)).toBeGreaterThanOrEqual(screen.inset?.top ?? 0);
  });

  it.each(PHONES)('$name: the garage keeps its buttons in view', (screen) => {
    expect(raw(one('.garage-actions'), 'position', screen)).toBe('sticky');
  });

  it.each(PHONES)('$name: the name of the car stays off "Rear view"', (screen) => {
    const room = screen.width - 2 * Math.max(12, screen.inset?.left ?? 0), picture = LYING.includes(screen) ? room * 0.4 : room;
    // Both stand at the lower edge of the picture: 14 and 80 pixels for the button, 272 and 18 for "SPROTO GOLDEN SWITCHBACK".
    if (raw(one('.driver-tag'), 'bottom', screen) !== 'auto') expect(picture).toBeGreaterThanOrEqual(14 + 80 + 272 + 18);
    else expect(px(one('.driver-tag'), 'top', screen)).toBeLessThan(20);
  });

  it('568x320: the longest names of circuits stay on one line, and the map in its frame', () => {
    const button = one('#circuits button'), type = fontSize(button, SMALLEST), row = SMALLEST.width - 22;
    const width = (row * 0.58 - 2) / 2, [, right, , left] = split(raw(button, 'padding', SMALLEST), ' ').map((part) => pixels(part, SMALLEST, width));
    // "09" and "Seven Wonders Rally", in times the font size.
    expect((0.89 + 7.42) * type + px(button, 'gap', SMALLEST) + left + right).toBeLessThanOrEqual(width);
    expect(raw(one('.route-chart'), 'grid-template-rows', SMALLEST)).toBe('minmax(0,1fr)');
  });

  it('568x320: all three modes and both buttons are in sight', () => {
    const mode = one('.mode'), [above] = split(raw(one('.mode-section'), ['padding', 'padding-block'], SMALLEST), ' ');
    const pad = pixels(split(raw(mode, ['padding', 'padding-block'], SMALLEST), ' ')[0], SMALLEST);
    // The title, the circuit under it with its margins, the modes with their icon of 36 pixels, and the row of buttons.
    const height = pixels(above, SMALLEST) + fontSize(one('.mode-section h2'), SMALLEST) + 4 + 37 + 3 * (36 + 2 + 2 * pad) + 2 * 6 + 8 + 61;
    expect(height).toBeLessThanOrEqual(SMALLEST.height);
  });

  it.each(LYING)('$name: every row of the pause menu is in sight, also in a test drive', (screen) => {
    close();
    $('pause').click();
    const list = one('#overlay .timing-rows'), count = list.querySelectorAll('button').length;
    expect(count).toBe(6);
    const fits = (rows, element) => {
      const lines = /repeat\(2/.test(raw(element, 'grid-template-columns', screen)) ? Math.ceil(rows / 2) : rows;
      const [pad] = split(raw(one('#overlay .panel'), 'padding', screen), ' ');
      const [above, , below] = split(raw($('overlay'), 'padding', screen), ' ').map((part) => pixels(part, screen));
      // The frame, the title, the circuit under it, and rows of 44 pixels 2 apart. A pixel or two may go under the edge.
      return 12 + 2 * pixels(pad, screen) + 32 + 28 + lines * 46 <= Math.min(screen.height * 0.96, screen.height - above - below) + 4;
    };
    // In two columns the line above "Restart" would be half as wide as the menu.
    const line = (rows) => [px(rows.querySelector('.section-break'), 'margin-top', screen), raw(rows.querySelector('.section-break'), 'border-top-color', screen)];
    const paired = (rows) => /repeat\(2/.test(raw(rows, 'grid-template-columns', screen));
    expect(fits(6, list), 'six rows').toBe(true);
    if (paired(list)) expect(line(list)).toEqual([0, 'transparent']);
    // As in a race. A copy: happy-dom remembers which rules matched an element.
    const race = list.cloneNode(true);
    race.querySelector('#panel-tools').remove();
    list.replaceWith(race);
    expect(fits(5, race), 'five rows').toBe(true);
    if (paired(race)) expect(line(race)).toEqual([0, 'transparent']);
    close();
  });
});

describe('the values in the menus of a phone', () => {
  it.each(PHONES)('$name: every row of Settings fits in the panel, also with the focus', (screen) => {
    close();
    OPEN.settings();
    const list = one('#overlay .timing-rows'), row = one('.volume-row'), width = inside(screen, 6);
    const flex = raw(row, ['flex', 'flex-basis'], screen), grid = raw(list, 'grid-template-columns', screen);
    // A plain `1fr` column, or none, grows with its content instead.
    expect(String(flex ?? grid), 'the list can be wider than the panel').toMatch(/%|minmax\(0/);
    const column = flex ? pixels(flex.replace(/^\d \d /, ''), screen, width) : /repeat\(2/.test(grid) ? (width - 18) / 2 : width;
    const type = fontSize(row, screen), room = column - sides(row, screen) - 2;
    const number = one('.volume-value'), em = (name) => parseFloat(raw(number, name, screen));
    // The mark, "Graphics" as the longest word that starts a row, the slider and its number, 8 pixels apart.
    const needed = 0.8 * type + 2.9 * type + px(one('.volume-row input'), 'min-width', screen) + em('min-width') * em('font-size') * type + 3 * 8;
    expect(needed).toBeLessThanOrEqual(room);
    // "Auto (phone)", with 23 pixels for the frame and the arrow.
    expect(4.7 * type + 23).toBeLessThanOrEqual(room * parseFloat(raw($('graphics-choice'), 'max-width', screen)) / 100);
    close();
  });

  it.each(PHONES)('$name: Test Drive shows its longest values', (screen) => {
    close();
    OPEN.tools();
    const width = inside(screen, 1), pair = $('test-lap').closest('.pair');
    const half = Math.min(...columns(raw(pair, 'grid-template-columns', screen), width, px(pair, 'gap', screen), screen));
    // "12 · Research Camp Return" and "Lap 3 · door open", in times the font size. In every list 45 pixels are its frame and arrow.
    for (const [id, room, display, mono] of [['sector-choice', width, 9.5, 16], ['test-lap', half, 6.1, 10.3]]) {
      const type = /--display/.test(raw($(id), ['font', 'font-family'], screen)) ? display : mono;
      // At least 16 pixels for fingers, or iOS zooms into the list.
      expect(type * Math.max(16, fontSize($(id), screen)), id).toBeLessThanOrEqual(room - 45);
    }
    // Beside each other where there is room: then all five lists fit on the screen at once.
    if (screen.width >= 375) expect(half).toBeLessThan(width);
    close();
  });

  it.each(PHONES)('$name: Controller setup shows the longest input, beside its whole label', (screen) => {
    close();
    OPEN.settings();
    $('edit-pad').click();
    const dialog = one('dialog.ctrl-panel'), row = one('.ctrl-row');
    // Without a word from us, a browser keeps a dialog 2em and 6 pixels narrower than the screen.
    const most = px(dialog, 'max-width', screen) ?? screen.width - 6 - 2 * 14;
    const width = Math.min(px(dialog, 'width', screen), most) - 2 - sides(one('.ctrl-body'), screen);
    const [label, input, assign] = columns(raw(row, 'grid-template-columns', screen), width, px(row, 'gap', screen), screen);
    // "Right stick click" at 16 pixels, and 30 for the frame and the arrow. "Accelerate" behind its dot.
    expect(input).toBeGreaterThanOrEqual(109 + 30);
    expect(label).toBeGreaterThanOrEqual(62 + 12);
    // "Cancel" on the button that waits for an input, in times the font size, inside a line of 1 pixel, with 1 more to spare.
    const button = one('.ctrl-row button');
    expect(3.12 * fontSize(button, screen) + 4 + sides(button, screen)).toBeLessThanOrEqual(assign);
    close();
  });
});
