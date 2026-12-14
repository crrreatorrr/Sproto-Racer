// Settings volume sliders (docs/audio/SOUND_ARCHITECTURE.md §15.2).
//
// main.js puts `volumeRowsHtml(audio.volumes())` right after the Settings Sound row (`#audio`,
// which stays as it is) and calls `bindVolumeRows($('overlay'), audio)` after painting the panel.
// The facade persists the values (sproto.vol.master|music|sfx). Moving a slider plays ui.slider
// through ui-sounds.js (a delegated `input` listener); letting go of the effects slider plays a
// ui.confirm preview so the new level can be heard.

import './volume-ui.css';

export const VOLUME_BUSES = Object.freeze(['master', 'music', 'sfx']);
const LABELS = Object.freeze({ master: 'Master volume', music: 'Music volume', sfx: 'Effects volume' });
const DEFAULTS = Object.freeze({ master: 0.85, music: 0.7, sfx: 0.9 });

/** 0..1 → a whole percentage on the slider's 5 % steps. */
export function toPercent(v01, fallback = 1) {
  const v = Number.isFinite(+v01) ? +v01 : fallback;
  return Math.round(Math.min(1, Math.max(0, v)) * 20) * 5;
}

export function valueText(percent) {
  return percent + ' %';
}

/** Three slider rows, Master, Music and Effects. */
export function volumeRowsHtml(volumes = {}) {
  return VOLUME_BUSES.map((bus) => {
    const p = toPercent(volumes?.[bus], DEFAULTS[bus]);
    return `<label class="setting-row volume-row" for="vol-${bus}">${LABELS[bus]}`
      + `<input type="range" id="vol-${bus}" data-volume="${bus}" min="0" max="100" step="5" value="${p}" aria-valuetext="${valueText(p)}">`
      + `<span class="volume-value" aria-hidden="true">${p}</span></label>`;
  }).join('');
}

/** Wires the sliders inside `root` to `audio.setVolume(bus, 0..1)`. Safe to call on every repaint. */
export function bindVolumeRows(root, audio) {
  if (!root?.querySelectorAll) return;
  for (const input of root.querySelectorAll('input[data-volume]')) {
    if (input.dataset.volumeBound === '1') continue;
    input.dataset.volumeBound = '1';
    const bus = input.dataset.volume;
    const sync = () => {
      const p = Math.min(100, Math.max(0, Math.round(+input.value || 0)));
      input.setAttribute('aria-valuetext', valueText(p));
      const shown = input.parentElement?.querySelector('.volume-value');
      if (shown) shown.textContent = String(p);
      return p;
    };
    input.addEventListener('input', () => {
      const p = sync();
      try { audio?.setVolume?.(bus, p / 100); } catch { /* sound never breaks the menu */ }
    });
    input.addEventListener('change', () => {
      const p = sync();
      try {
        audio?.setVolume?.(bus, p / 100);
        if (bus === 'sfx') audio?.tone?.('click');
      } catch { /* ignore */ }
    });
    // Up and Down move between rows (main.js) instead of nudging the value.
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') e.preventDefault();
    });
  }
}
