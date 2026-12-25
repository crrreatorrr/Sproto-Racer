import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTouchDrive } from '../src/touch-drive.js';
import { mountUI } from '../src/ui.js';
import { SIDEWAYS, TABLET, UPRIGHT, fontSize, loadStyles, pixels, px, rules, taller, value } from './phone-styles.js';

// The race screen and the menus on phone screens, by the rules of the stylesheets (phone-styles.js).
const SHEETS = ['src/audio/volume-ui.css', 'src/controller.css', 'src/style.css', 'src/race-menus.css', 'src/touch.css'];

const $ = (id) => document.getElementById(id);
const one = (selector) => document.querySelector(selector);

let touch;
const settings = { touchAuto: true };
beforeAll(() => {
  loadStyles(SHEETS);
  document.body.innerHTML = '<div id="app"></div>';
  mountUI();
  touch = createTouchDrive({
    root: $('game'), input: { settings, rawPad: () => null, attachTouch() {} }, device: { coarse: true },
    state: () => ({ driving: true, countdown: 0, car: 'barrage', mode: 'race' }),
  });
  $('game').hidden = false;
  touch.read();
  $('reserve-hud').hidden = false;
  $('overlay').innerHTML = `<section class="panel"><div class="timing-rows"><label class="setting-row"><select id="pick"></select></label>
    <button id="row">Resume race</button></div><button id="plain">Back</button><label id="field">x</label></section>`;
});

/** Where the parts of the touch HUD stand, in pixels from the top left. */
function boxes(screen) {
  const { width: W, height: H } = screen;
  const corner = (element, size = {}) => {
    const w = size.w ?? px(element, 'width', screen), h = size.h ?? Math.max(px(element, 'height', screen) ?? 0, px(element, 'min-height', screen) ?? 0);
    const left = value(element, ['left'], screen), right = value(element, ['right'], screen);
    const top = value(element, ['top'], screen), bottom = value(element, ['bottom'], screen);
    const x = left ? pixels(left.raw, screen) : W - pixels(right.raw, screen) - w - (px(element, 'margin-right', screen) ?? 0);
    const y = top ? pixels(top.raw, screen) : H - pixels(bottom.raw, screen) - h;
    return { x, y, w, h };
  };
  const button = (name) => one(`[data-drive="${name}"]`);
  const out = {};
  for (const name of settings.touchAuto ? ['drift', 'brake', 'fire'] : ['drift', 'brake', 'gas', 'fire']) out[name] = corner(button(name));
  out.boost = corner($('drift-boost'));
  out.item = corner(one('.item-slots'), { w: px($('item-hud'), 'width', screen) + 4 + px($('reserve-hud'), 'width', screen), h: 50 });
  out.map = corner($('minimap'));
  // The faint track that shows where to steer, drawn around its own middle.
  const thumb = one('.touch-thumb'), track = one('.touch-track');
  const scale = Number(value(thumb, ['transform'], screen)?.raw.match(/scale\((.+)\)/)?.[1] ?? 1);
  const wide = px(track, 'width', screen) * scale, high = px(track, 'height', screen) * scale;
  out.thumb = { x: px(thumb, 'left', screen) - wide / 2, y: screen.height - px(thumb, 'bottom', screen) - high / 2, w: wide, h: high };
  const top = pixels('var(--top)', screen), left = pixels('var(--left)', screen), right = pixels('var(--right)', screen);
  // The longest line in it, circuit and mode, is cut at its own limit. Then the padding and the frame.
  out.place = { x: left, y: top, w: Math.max(104, px($('mode-tag'), 'max-width', screen) + 22), h: 56 };
  // 9 characters of the 19px clock and its frame, the gap, and Pause.
  out.clock = { x: W - right - 184, y: top, w: 184, h: 56 };
  const meter = { w: px($('meterbox'), 'width', screen), h: 60 }, speed = { w: 64, h: 48 }, bottom = pixels('var(--bottom)', screen);
  const row = one('.race-bottom');
  if (value(row, ['flex-direction'], screen)?.raw === 'column-reverse') {
    out.meter = { x: left, y: H - bottom - 78 - meter.h, ...meter };
    out.speed = { x: left, y: out.meter.y - 4 - speed.h, ...speed };
  } else {
    const start = value(row, ['justify-content'], screen).raw === 'center' ? (W - meter.w - 4 - speed.w) / 2 : left + 170;
    out.meter = { x: start, y: H - bottom - meter.h, ...meter };
    out.speed = { x: start + meter.w + 4, y: H - bottom - speed.h, ...speed };
  }
  return out;
}
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('the race screen under two thumbs', () => {
  for (const auto of [true, false]) {
    it.each([...SIDEWAYS, ...UPRIGHT, ...TABLET])(`$name: nothing overlaps or leaves the screen${auto ? '' : ', with a GAS button'}`, (screen) => {
      settings.touchAuto = auto;
      touch.read();
      const all = Object.entries(boxes(screen));
      const inset = { left: 0, right: 0, bottom: 0, top: 0, ...screen.inset };
      for (const [name, box] of all) {
        expect(box.x, name + ' left').toBeGreaterThanOrEqual(inset.left);
        expect(box.y, name + ' top').toBeGreaterThanOrEqual(inset.top);
        expect(box.x + box.w, name + ' right').toBeLessThanOrEqual(screen.width - inset.right);
        expect(box.y + box.h, name + ' bottom').toBeLessThanOrEqual(screen.height - inset.bottom);
      }
      const hits = all.flatMap(([a, boxA], i) => all.slice(i + 1).filter(([, boxB]) => overlap(boxA, boxB)).map(([b]) => a + ' on ' + b));
      expect(hits).toEqual([]);
    });
  }

  it.each([...SIDEWAYS, ...UPRIGHT, ...TABLET])('$name: DRIFT is at least 84 pixels and the rest at least 44', (screen) => {
    settings.touchAuto = false;
    touch.read();
    const { drift, brake, gas, fire, boost, item } = boxes(screen);
    expect(Math.min(drift.w, drift.h)).toBeGreaterThanOrEqual(84);
    for (const box of [brake, gas, fire, boost, item]) expect(Math.min(box.w, box.h)).toBeGreaterThanOrEqual(44);
    expect(taller($('pause'), screen)).toBeGreaterThanOrEqual(44);
    for (const button of document.querySelectorAll('#drive-toolbar button')) expect(taller(button, screen)).toBeGreaterThanOrEqual(44);
    expect(value($('boost-key'), ['display'], screen).raw).toBe('none');
  });

  it('lets a finger through a greyed-out Drift boost to the controls behind it', () => {
    const rule = rules.find(({ selector }) => selector === '#game[data-touch="on"] #drift-boost:disabled');
    expect(rule?.declarations.get('pointer-events')).toBe('none');
    // The HUD row it stands in lets fingers through as well.
    expect(value(document.querySelector('.race-bottom'), ['pointer-events'], SIDEWAYS[0]).raw).toBe('none');
  });

  it.each([...SIDEWAYS, ...UPRIGHT, ...TABLET])('$name: the mode stands in its plate without a cut', (screen) => {
    expect(value($('course-tag'), ['display'], screen)?.raw).toBe('none');
    // The longest one is "ONLINE RACE". A letter of the mono font is 0.612 times its size wide.
    const tag = $('mode-tag'), space = value(tag, ['letter-spacing'], screen)?.raw === '0' ? 0 : 0.08;
    expect(11 * (0.612 + space) * fontSize(tag, screen)).toBeLessThanOrEqual(px(tag, 'max-width', screen));
  });

  it('keeps the usual HUD while the touch controls are away', () => {
    // A copy: happy-dom remembers which rules matched an element, also after the attribute has gone.
    const away = $('game').cloneNode(true), [screen] = TABLET;
    away.removeAttribute('data-touch');
    const raw = (selector, name) => value(away.querySelector(selector), [name], screen)?.raw;
    expect(raw('.touch-drive', 'display')).toBe('none');
    expect(raw('#meterbox', 'position')).toBe('absolute');
    expect(raw('#minimap', 'position')).toBe(undefined);
    expect(raw('#boost-key', 'display')).toBe(undefined);
    expect(raw('#course-tag', 'display')).toBe(undefined);
  });

  it('does not let two thumbs zoom, scroll or select', () => {
    const [screen] = SIDEWAYS, raw = (name) => value($('game'), [name], screen).raw;
    expect([raw('touch-action'), raw('user-select'), raw('-webkit-touch-callout')]).toEqual(['none', 'none', 'none']);
    $('game').setAttribute('data-zoomed', '');
    expect(raw('touch-action')).toContain('pinch-zoom');
    $('game').removeAttribute('data-zoomed');
  });

  it.each([...SIDEWAYS, ...UPRIGHT, ...TABLET])('$name: the online line stays off the controls, the plates and the countdown', (screen) => {
    settings.touchAuto = false;
    touch.read();
    const note = $('online-note'), all = boxes(screen);
    // 16px type needs 250 pixels for the longest line (measured with the font), 19px needs 297.
    const text = fontSize(note, screen) > 16 ? 297 : 250, most = pixels(value(note, ['max-width'], screen).raw, screen);
    const w = Math.min(text + 26, most), lines = Math.ceil(text / (w - 26)), h = lines * fontSize(note, screen) * 1.2 + 12;
    const top = value(note, ['top'], screen).raw, countdown = screen.height * 0.34;
    const y = top === 'auto' ? screen.height - px(note, 'bottom', screen, screen.height) - h : pixels(top, screen);
    const box = { x: (screen.width - w) / 2, y, w, h };
    expect(y + h).toBeLessThan(countdown);
    for (const [name, other] of Object.entries(all)) expect(overlap(box, other), name).toBe(false);
  });
});

describe('the menus on a phone', () => {
  const screens = [...SIDEWAYS, ...UPRIGHT];

  it.each(screens)('$name: every control is at least 44 pixels high', (screen) => {
    const controls = [
      ...document.querySelectorAll('.start-actions nav button,.race-setup footer button,.launch-row button'), $('turn-model'), $('row'), $('plain'), $('pick').parentElement,
    ];
    expect(controls.length).toBeGreaterThan(10);
    for (const control of controls) expect(taller(control, screen), control.id || control.className).toBeGreaterThanOrEqual(44);
    $('circuits').innerHTML = '<button aria-pressed="false"><span>01</span><b>Test Track 01</b></button>';
    if (screen.height < 520) expect(value($('circuits'), ['grid-template-rows'], screen).raw).toBe('repeat(5,minmax(44px,1fr))');
    else expect(taller(one('#circuits button'), screen)).toBeGreaterThanOrEqual(44);
  });

  it.each(screens)('$name: nothing to read is under 13 pixels', (screen) => {
    const texts = document.querySelectorAll('.start-actions p,.start-actions nav button,.hub-account:not([data-hub-race]),.hub-relic-caption,.mode-counter,.mode-body small,.mode-body b,.mode-course,#device-info,#course-spec,#row,#plain,#field');
    expect(texts.length).toBeGreaterThan(12);
    for (const text of texts) expect(fontSize(text, screen), text.id || text.className).toBeGreaterThanOrEqual(13);
  });

  it.each(SIDEWAYS)('$name: the main menu is one row, and its six buttons fit', (screen) => {
    const nav = one('.start-actions nav');
    expect([...nav.children].map((button) => button.id)).toEqual(['setup-race', 'race-online', 'open-garage', 'open-items', 'graphics', 'return-hub']);
    expect(value(nav, ['display'], screen).raw).toBe('flex');
    // The six labels are 20.6 times the font size wide (measured), and each button adds its marker and padding.
    const size = fontSize(nav.children[0], screen), inset = screen.inset?.left ?? 0;
    expect(size * (20.6 + 6 * 0.99) + 20).toBeLessThan(screen.width - 2 * Math.max(8, inset));
  });

  it.each(UPRIGHT)('$name: the main menu is two columns, with the last button across both', (screen) => {
    expect(value(one('.start-actions nav'), ['grid-template-columns'], screen).raw).toBe('1fr 1fr');
    expect(value($('return-hub'), ['grid-column'], screen).raw).toBe('1/-1');
  });

  it('cuts off a long name in the account line, but not what went wrong, except at the end of a race on a low screen', () => {
    const line = document.createElement('p');
    line.className = 'hub-line';
    one('#overlay .panel').append(line);
    const wraps = (element, screen, trouble) => {
      element.dataset.trouble = trouble;
      return value(element, ['white-space'], screen).raw;
    };
    for (const screen of screens) {
      for (const element of [$('hub-account'), line]) {
        expect(wraps(element, screen, 'false')).toBe('nowrap');
        // There a second row would push the race time under the buttons (phone-menus.test.js).
        expect(wraps(element, screen, 'true')).toBe(element === line && screen.height <= 520 ? 'nowrap' : 'normal');
      }
      // A second line would push the race display down.
      expect(wraps($('hub-account-race'), screen, 'true')).toBe('nowrap');
    }
    line.remove();
  });

  it('never zooms into a field, and leaves pinch zoom to the menus', () => {
    for (const screen of screens) expect(fontSize($('pick'), screen)).toBeGreaterThanOrEqual(16);
    const plain = document.createElement('select');
    one('#overlay .panel').append(plain);
    expect(value(plain, ['font', 'font-size'], SIDEWAYS[0]).raw).toBe('max(16px,1em)');
    plain.remove();
    expect(value(document.documentElement, ['touch-action'], SIDEWAYS[0]).raw).toBe('manipulation');
    expect(readFileSync('index.html', 'utf8')).not.toMatch(/user-scalable|maximum-scale/);
  });
});
