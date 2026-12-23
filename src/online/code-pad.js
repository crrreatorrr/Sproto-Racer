// Spelling a room code with a gamepad, inside the text field itself: there is no keyboard on the screen.
// A starts it. Then up and down change the letter at the current place, which the field shows selected,
// left and right go to another place, A goes on and joins after the last one, and B stops.
// menuPad in src/main.js hands every frame of the pad to the field that has the focus, as `padPress`.

import { UI_SOUND_EVENT } from '../audio/ui-sounds.js';
import { ROOM_ALPHABET, ROOM_CODE_LENGTH } from '../net/protocol.js';

const START = 'A';
// Held up or down runs through the letters: there are 31.
const HOLD_MS = 400;
const REPEAT_MS = 90;

const READY = 'With a controller, A / Cross spells the code.';
const spelling = (last) => `Up and down change the letter. Left goes back, A / Cross ${last ? 'joins' : 'goes on'}, B / Circle stops.`;

/**
 * Lets a gamepad spell the code in `field`. `help` is the line that explains it, empty until a
 * controller is in use, and `said` the one that a screen reader reads out. `join` sends the code.
 * Returns what ends the spelling, for when the player types instead.
 */
export function wireCodePad(field, { help, said, join }) {
  let place = -1; // the letter being chosen, or -1
  let turnAt = Infinity; // when a held direction turns the letter again

  const explain = () => {
    const text = place >= 0 ? spelling(place === ROOM_CODE_LENGTH - 1) : field.closest('[data-pad]') ? READY : '';
    if (help.textContent !== text) help.textContent = text;
  };
  const show = (text) => {
    field.setSelectionRange(place, place + 1);
    said.textContent = text;
    explain();
    document.dispatchEvent(new CustomEvent(UI_SOUND_EVENT, { detail: { trigger: 'ui.focus' } }));
  };
  const go = (to) => {
    place = Math.max(0, Math.min(ROOM_CODE_LENGTH - 1, to));
    if (field.value.length === place) field.value += START;
    show(`${place + 1} of ${ROOM_CODE_LENGTH}: ${field.value[place]}`);
  };
  const turn = (by) => {
    const at = ROOM_ALPHABET.indexOf(field.value[place]), count = ROOM_ALPHABET.length;
    // A typed letter that no code has, such as O, gives way to the first one.
    const letter = at < 0 ? START : ROOM_ALPHABET[(at + by + count) % count];
    field.value = field.value.slice(0, place) + letter + field.value.slice(place + 1);
    show(letter);
  };
  const stop = () => {
    if (place < 0) return;
    place = -1;
    said.textContent = '';
    explain();
  };

  /** One frame of the pad, as padEdges() lists it: just pressed, and held. True when the field used it. */
  field.padPress = ([accept, back, up, down, left, right, menu], held, now) => {
    if (place < 0) {
      explain();
      if (!accept) return false;
      field.value = field.value.toUpperCase().replace(/[\s-]+/g, '').slice(0, ROOM_CODE_LENGTH);
      turnAt = Infinity;
      // A whole code starts over. Part of one goes on where it ended.
      go(field.value.length === ROOM_CODE_LENGTH ? 0 : field.value.length - 1);
    } else if (back || menu) {
      stop();
      field.setSelectionRange(field.value.length, field.value.length);
    } else if (accept) {
      if (place < ROOM_CODE_LENGTH - 1) go(place + 1);
      else { stop(); join(); }
    } else if (held[2] || held[3]) {
      // Before left and right: a stick pushed up is rarely pushed quite straight.
      if (up || down || now >= turnAt) {
        turn(held[2] ? 1 : -1);
        turnAt = now + (up || down ? HOLD_MS : REPEAT_MS);
      }
    } else {
      turnAt = Infinity;
      if (left || right) go(place + (left ? -1 : 1));
    }
    return true;
  };
  field.onblur = stop;
  explain();
  return stop;
}
