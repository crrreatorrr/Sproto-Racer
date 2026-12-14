// Menu sounds (src/audio/ui-sounds.js) and the Settings volume sliders (src/audio/volume-ui.js)
// in happy-dom, against a fake core. No AudioContext, no fetch.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clickTrigger, createUiSounds } from '../src/audio/ui-sounds.js';
import { bindVolumeRows, toPercent, volumeRowsHtml } from '../src/audio/volume-ui.js';

let played;
let ui;
let clock;
const core = { play: (trigger, opts) => { played.push(trigger); return { stop() {} }; } };

beforeEach(() => {
  played = [];
  clock = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  document.body.innerHTML = `
    <div id="lobby">
      <button id="setup-race">Race</button>
      <button data-track="track02" aria-pressed="false">Crestline</button>
      <div class="garage"><div class="garage-choices garage-car-choices">
        <button data-choice="apex" data-locked="false" aria-disabled="false">Apex</button>
        <button data-choice="saucer" data-locked="true" aria-disabled="true">Saucer</button>
      </div><div class="garage-actions"><button class="garage-back">Back</button><button class="launch" id="garage-next">START RACE</button></div></div>
      <button id="turn-model">Rear view</button>
      <p id="paddock-note" hidden></p>
    </div>
    <div id="overlay" hidden><div>
      <div class="timing-rows"><button id="audio" aria-pressed="false" aria-label="Enable sound">Sound<strong>Off</strong></button></div>
    </div></div>`;
  ui = createUiSounds(core);
});

afterEach(() => {
  ui.dispose();
  vi.restoreAllMocks();
});

const $ = (id) => document.getElementById(id);
const later = (ms) => { clock += ms; };

describe('ui sounds', () => {
  it('names each kind of menu click', () => {
    expect(clickTrigger($('setup-race'))).toBe('ui.confirm');
    expect(clickTrigger(document.querySelector('[data-track]'))).toBe('ui.circuit.select');
    expect(clickTrigger(document.querySelector('[data-choice="apex"]'))).toBe('ui.garage.swap');
    expect(clickTrigger(document.querySelector('[data-choice="saucer"]'))).toBe('ui.locked');
    expect(clickTrigger(document.querySelector('.garage-back'))).toBe('ui.back');
    expect(clickTrigger($('garage-next'))).toBe('ui.race.start');
    expect(clickTrigger($('turn-model'))).toBe('ui.garage.view');
    expect(clickTrigger($('audio'))).toBe('toggle');
    expect(clickTrigger($('audio').querySelector('strong'))).toBe('toggle');
  });

  it('plays a click after the element handler, reading the toggle state it left', () => {
    $('audio').onclick = () => $('audio').setAttribute('aria-pressed', 'true');
    $('audio').click();
    expect(played).toEqual(['ui.toggle.on']);
    later(100);
    $('setup-race').click();
    expect(played).toEqual(['ui.toggle.on', 'ui.confirm']);
  });

  it('lets a panel sound answer the click that opened or closed it', () => {
    $('setup-race').onclick = () => ui.overlay({ screen: 'lobby', modal: 'settings' });
    $('setup-race').click();
    expect(played).toEqual(['ui.panel.open']);
    later(500);
    ui.overlay({ screen: 'lobby', modal: '' });
    expect(played).toEqual(['ui.panel.open', 'ui.panel.close']);
  });

  it('plays pause and resume in a race, nothing for the finish panel, and stays quiet for a cutscene', () => {
    ui.overlay({ screen: 'game', modal: 'pause' });
    later(200);
    ui.overlay({ screen: 'game', modal: '' });
    later(200);
    ui.overlay({ screen: 'game', modal: 'finish' });
    later(200);
    ui.overlay({ screen: 'lobby', modal: '' });
    ui.story('c3');
    ui.overlay({ screen: 'lobby', modal: 'story' });
    expect(played).toEqual(['ui.pause', 'ui.resume']);
  });

  it('plays focus moves, but not right after a panel opens or a pointer click', () => {
    $('setup-race').focus();
    expect(played).toEqual(['ui.focus']);
    later(100);
    ui.overlay({ screen: 'lobby', modal: 'settings' });
    $('audio').focus();
    expect(played).toEqual(['ui.focus', 'ui.panel.open']);
    later(300);
    document.dispatchEvent(new Event('pointerdown'));
    document.querySelector('[data-track]').focus();
    expect(played.length).toBe(2);
  });

  it('plays a sound the controller setup asks for', () => {
    document.dispatchEvent(new CustomEvent('sproto:ui-sound', { detail: { trigger: 'ui.bind.saved' } }));
    document.dispatchEvent(new CustomEvent('sproto:ui-sound', { detail: { trigger: 'race.go' } }));
    expect(played).toEqual(['ui.bind.saved']);
  });

  it('plays a notice when the paddock note appears', async () => {
    ui.overlay({ screen: 'lobby', modal: '' });
    $('paddock-note').hidden = false;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(played).toEqual(['ui.notice']);
  });
});

describe('volume sliders', () => {
  it('renders three rows after the Sound row without touching it', () => {
    // As main.js paints the Settings panel: the rows follow the Sound button in one template.
    const rows = $('overlay').querySelector('.timing-rows');
    rows.innerHTML = `<button id="audio" aria-pressed="false" aria-label="Enable sound">Sound<strong>Off</strong></button>${volumeRowsHtml({ master: 0.85, music: 0.7, sfx: 0.9 })}`;
    expect(rows.children[0].id).toBe('audio');
    const sliders = [...rows.querySelectorAll('input[type=range]')];
    expect(sliders.map((s) => s.id)).toEqual(['vol-master', 'vol-music', 'vol-sfx']);
    expect(sliders.map((s) => s.value)).toEqual(['85', '70', '90']);
    expect(sliders[0].getAttribute('aria-valuetext')).toBe('85 %');
    expect(rows.querySelector('label[for="vol-music"]').textContent).toContain('Music volume');
    expect($('audio').textContent).toContain('Off');
    expect($('audio').getAttribute('aria-label')).toBe('Enable sound');
    expect(toPercent(0.333)).toBe(35);
    expect(toPercent(undefined, 0.7)).toBe(70);
  });

  it('sets the bus volume as it moves, previews effects on release, and binds once', () => {
    const rows = $('overlay').querySelector('.timing-rows');
    rows.insertAdjacentHTML('beforeend', volumeRowsHtml({ master: 1, music: 0.5, sfx: 0.5 }));
    const audio = { setVolume: vi.fn(), tone: vi.fn() };
    bindVolumeRows($('overlay'), audio);
    bindVolumeRows($('overlay'), audio);
    const music = $('vol-music');
    music.value = '40';
    music.dispatchEvent(new Event('input', { bubbles: true }));
    expect(audio.setVolume).toHaveBeenCalledTimes(1);
    expect(audio.setVolume).toHaveBeenLastCalledWith('music', 0.4);
    expect(music.getAttribute('aria-valuetext')).toBe('40 %');
    expect(played).toEqual(['ui.slider']);
    const sfx = $('vol-sfx');
    sfx.value = '75';
    sfx.dispatchEvent(new Event('change', { bubbles: true }));
    expect(audio.setVolume).toHaveBeenLastCalledWith('sfx', 0.75);
    expect(audio.tone).toHaveBeenCalledWith('click');
    const up = new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true });
    music.dispatchEvent(up);
    expect(up.defaultPrevented).toBe(true);
  });

  it('a listener that hits a bad target or a broken core stays inside the sound code', () => {
    const pageErrors = [];
    const onError = (e) => pageErrors.push(e);
    window.addEventListener('error', onError);
    const odd = document.createElement('button');
    odd.closest = () => { throw new Error('detached node'); };
    $('lobby').append(odd);
    expect(() => {
      odd.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      odd.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }).not.toThrow();
    const broken = createUiSounds({ play: () => { throw new Error('no context'); } });
    expect(() => $('setup-race').click()).not.toThrow();
    broken.dispose();
    window.removeEventListener('error', onError);
    expect(pageErrors).toEqual([]);
  });
});
