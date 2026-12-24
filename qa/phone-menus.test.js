// @vitest-environment-options { "url": "http://127.0.0.1:5320/?mute=1&quality=low&shadows=off" }
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { $, dismissStory, overlay, preparePage, startRace, step } from './page-stand-ins.js';
import { SIDEWAYS, SMALLEST, TABLET, UPRIGHT, fontSize, loadStyles, pixels, px, split, value } from './phone-styles.js';

// The menus of the real page (src/main.js) at phone sizes: the way back is in reach without a swipe,
// and no value is cut off. Nothing is laid out here, so this adds up what the stylesheets say. The
// widths of the texts, of a list's own arrow and of the mark on a focused row were measured in Chrome.

vi.mock('three', async (importOriginal) => (await import('./page-stand-ins.js')).withFakeRenderer(await importOriginal()));

const SHEETS = ['src/audio/volume-ui.css', 'src/controller.css', 'src/style.css', 'src/race-menus.css', 'src/touch.css', 'src/online/online.css', 'src/hub/items.css'];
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
afterAll(() => { vi.unstubAllGlobals(); });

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
  const tracks = split(text.trim(), ' ').map((track) => {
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
      if (list !== panel) expect(raw(list, 'display', screen), screen.name).toBe('flex');
      for (const control of panel.querySelectorAll('button,select,input')) expect(list.contains(control), `${screen.name}: ${control.id}`).toBe(true);
      // The list passes behind it, and does not show through.
      expect(raw(bar, 'background', screen), screen.name).toMatch(/^(#[\da-f]{3,6}|var\(--bg\))$/);
      // A row that gets the focus stops above it.
      expect(px(panel, 'scroll-padding-bottom', screen) ?? 0, screen.name).toBeGreaterThanOrEqual(44);
    }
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

describe('the screens before a race on a phone held sideways', () => {
  it.each(LYING)('$name: the circuits scroll between the title and the way back', (screen) => {
    expect([raw(one('.race-setup'), 'height', screen), raw(one('.race-setup'), 'min-height', screen)]).toEqual(['100svh', '0']);
    expect([raw($('circuits'), 'overflow-y', screen), raw($('circuits'), 'min-height', screen)]).toEqual(['auto', '0']);
    expect($('circuits').contains($('circuits-back'))).toBe(false);
  });

  it.each(PHONES)('$name: the garage keeps its buttons in view', (screen) => {
    expect(raw(one('.garage-actions'), 'position', screen)).toBe('sticky');
  });

  it.each(PHONES)('$name: the name of the car stays off "Rear view"', (screen) => {
    const room = screen.width - 2 * Math.max(12, screen.inset?.left ?? 0), picture = LYING.includes(screen) ? room * 0.4 : room;
    // Both stand at the lower edge of the picture: 14 and 80 pixels for the button, 200 and 18 for "SPROTO GOLDEN SWITCHBACK".
    if (raw(one('.driver-tag'), 'bottom', screen) !== 'auto') expect(picture).toBeGreaterThanOrEqual(14 + 80 + 200 + 18);
    else expect(px(one('.driver-tag'), 'top', screen)).toBeLessThan(20);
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
    expect(fits(6, list), 'six rows').toBe(true);
    // As in a race. A copy: happy-dom remembers which rules matched an element.
    const race = list.cloneNode(true);
    race.querySelector('#panel-tools').remove();
    list.replaceWith(race);
    expect(fits(5, race), 'five rows').toBe(true);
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
    const half = Math.min(...columns(raw(pair, 'grid-template-columns', screen), width, 10, screen));
    // "12 · Research Camp Return" and "Lap 3 · door open", in times the font size. In every list 44 pixels are its frame and arrow.
    for (const [id, room, display, mono] of [['sector-choice', width, 9.5, 16], ['test-lap', half, 6.1, 10.3]]) {
      const type = /--display/.test(raw($(id), ['font', 'font-family'], screen)) ? display : mono;
      // At least 16 pixels for fingers, or iOS zooms into the list.
      expect(type * Math.max(16, fontSize($(id), screen)), id).toBeLessThanOrEqual(room - 44);
    }
    close();
  });

  it.each([...TABLET, { name: '1280x800', width: 1280, height: 800 }])('$name: Test Drive keeps its looks on a larger screen', (screen) => {
    close();
    OPEN.tools();
    const row = one('#overlay .panel-actions');
    expect([['position'], ['padding'], ['margin-top', 'margin']].map((names) => raw(row, names, screen))).toEqual([undefined, undefined, '20px']);
    expect(raw($('sector-choice'), ['font', 'font-family'], screen)).not.toMatch(/--display/);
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
    const [label, input] = columns(raw(row, 'grid-template-columns', screen), width, px(row, 'gap', screen), screen);
    // "Right stick click" at 16 pixels, and 30 for the frame and the arrow. "Accelerate" behind its dot.
    expect(input).toBeGreaterThanOrEqual(109 + 30);
    expect(label).toBeGreaterThanOrEqual(62 + 12);
    close();
  });
});
