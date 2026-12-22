import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { createGarage } from '../src/garage.js';

const read = (path) => readFileSync(path, 'utf8');

describe('garage choices by keyboard (UI-2)', () => {
  let garage;
  const choices = () => [...document.querySelectorAll('[data-choice]')];
  const stops = () => choices().filter((b) => b.tabIndex === 0).map((b) => b.dataset.choice);

  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = `<main id="lobby"><button id="turn-model" hidden>Rear view</button>
      <span id="tag-driver"></span><b id="tag-car"></b><section id="garage" hidden></section>
      <button id="launch" data-action="START RACE">START RACE</button></main>`;
    garage = createGarage({ preview() {}, setGarage() {}, turn() {} }, () => {});
    garage.open({ firstStep: 'car' });
  });

  it('is one Tab stop, on the selected car', () => {
    expect(choices().length).toBeGreaterThan(40);
    expect(stops()).toEqual(['apex']);
  });

  it('moves the Tab stop with the arrow keys and leaves the selection alone', () => {
    garage.move(1);
    garage.move(1);
    expect(document.activeElement.dataset.choice).toBe('pogo');
    expect(stops()).toEqual(['pogo']);
    expect(document.querySelector('[data-choice][aria-pressed=true]').dataset.choice).toBe('apex');
  });

  it('still reaches the other garage buttons with the arrow keys', () => {
    garage.move(-1);
    garage.move(-1);
    expect(document.activeElement.id).toBe('garage-next');
    expect(stops()).toEqual(['apex']);
  });

  it('moves the Tab stop to a clicked car', () => {
    document.querySelector('[data-choice="gecko"]').click();
    expect(stops()).toEqual(['gecko']);
  });
});

describe('title screen text (UI-1)', () => {
  it('gives the story note at least 4.5:1 contrast on its panel', () => {
    const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const text = light(read('src/style.css').match(/#paddock-note\{[^}]*color:(#\w{6})/)[1]);
    const panel = light(read('src/race-menus.css').match(/\.paddock-info[^{}]*\{[^}]*background:(#\w{6})/)[1]);
    expect((Math.max(text, panel) + 0.05) / (Math.min(text, panel) + 0.05)).toBeGreaterThan(4.5);
  });
});

describe('load failure text (LOAD-2)', () => {
  const page = read('index.html');
  const run = () => {
    document.body.innerHTML = page.match(/<body>([\s\S]*?)<script type="module"/)[1];
    new Function('addEventListener', page.match(/<script>([\s\S]*?)<\/script>/)[1])((type, fn) => { listener = [type, fn]; });
  };
  let listener;

  it('stays hidden until a script fails to load', () => {
    run();
    const note = document.getElementById('load-failed');
    expect(note.hidden).toBe(true);
    const [type, fail] = listener;
    expect(type).toBe('error');
    fail({ target: window });
    fail({ target: document.createElement('img') });
    expect(note.hidden).toBe(true);
    fail({ target: document.createElement('script') });
    expect(note.hidden).toBe(false);
    expect(note.textContent).toMatch(/could not load/);
  });

  it('shows the text later when the script fails before the page is read', () => {
    run();
    const page = document.body.innerHTML, fail = listener[1];
    document.body.innerHTML = '';
    fail({ target: document.createElement('script') });
    const [type, ready] = listener;
    expect(type).toBe('DOMContentLoaded');
    document.body.innerHTML = page;
    ready();
    expect(document.getElementById('load-failed').hidden).toBe(false);
  });

  it('listens before the game script is requested, and does nothing once the game has mounted', () => {
    expect(page.indexOf('<script>')).toBeGreaterThan(-1);
    expect(page.indexOf('<script>')).toBeLessThan(page.indexOf('<script type="module"'));
    run();
    document.getElementById('app').innerHTML = '';
    expect(() => listener[1]({ target: document.createElement('script') })).not.toThrow();
  });
});
