import { IMPORT_TEXT, SESSION_ENDED_TEXT } from './sdk-next.js';

/**
 * What the hub makes the game ask or say, as panels of the main menu: the hub session has ended,
 * whether the progress of this device belongs to the account, and that an online win has earned an
 * item (when the result screen is gone by then). The words are the SDK's, so all games say the same. None of
 * them ever opens during a race: `src/main.js` keeps them until the player is back at the main menu.
 *
 * Each `paint…` answers the button that gets the focus.
 */

/**
 * The SDK has no words for a browser that refuses to store, and its other ones say that this device keeps the
 * progress. "Sign in to save" would be wrong as well: that leaves the page, and with it what only the page has.
 */
const endedUnkept = (why) => `Your hub session has ended, and ${why}. What is not saved yet is lost when you leave this page. After you sign in, your account saves what you do.`;
export const ENDED_UNKEPT = endedUnkept('this browser does not keep progress');
const ENDED_FULL = endedUnkept('this browser\u2019s storage is full');

/**
 * The one place that picks the words for an ended session. `records`: the game's record book. `unsaved`: its last
 * cloud save failed. That later saves go on does not mean that this one arrived, and "saved" is only said when it did.
 */
export function endedText({ savesContinue, atLoad }, records) {
  const unsaved = records.unsaved();
  if (!records.keeps() && (unsaved || !savesContinue)) return records.full?.() ? ENDED_FULL : ENDED_UNKEPT;
  if (savesContinue && unsaved) return SESSION_ENDED_TEXT.device;
  // The preview of the next SDK has no `loaded` yet.
  return SESSION_ENDED_TEXT[savesContinue ? 'saved' : atLoad ? 'loaded' : 'device'] ?? SESSION_ENDED_TEXT.device;
}

const heading = (title) => `<h2 id="panel-title">${title}<i aria-hidden="true">///</i></h2>`;

/** `text` goes in as text: the account's name is in the question. */
function panel(root, title, text, buttons) {
  root.innerHTML = `${heading(title)}<p id="notice-text" role="status"></p><div class="timing-rows">${buttons}</div>`;
  root.querySelector('#notice-text').textContent = text;
  return root.querySelector('.primary');
}

/** A panel with one button, which closes it. */
function message(root, title, text, close) {
  const button = panel(root, title, text, '<button class="primary" id="cancel-panel">Continue</button>');
  button.onclick = close;
  return button;
}

/** @param {{ signIn(): void, close(): void }} actions */
export function paintEndedNotice(root, ended, records, actions) {
  const signIn = panel(root, 'Hub session ended', endedText(ended, records), '<button class="primary" id="notice-signin">Sign in</button><button id="cancel-panel">Keep playing</button>');
  signIn.onclick = () => actions.signIn();
  root.querySelector('#cancel-panel').onclick = () => actions.close();
  return signIn;
}

/** `text`: the line of the SDK, "You earned Racing Stripes. …". */
export function paintEarnedNotice(root, text, close) {
  return message(root, 'New item', text, close);
}

const IMPORT_RESULTS = {
  imported: (name) => `Your progress is now in ${name}.`,
  pending: (name) => `Your progress is added on this device. The hub gets the rest the next time you play as ${name}.`,
  unkept: () => 'Your progress has not reached the hub yet, and this browser has no room for it. If it does not get through, we will ask again the next time you play.',
  failed: () => 'That did not work. Nothing has changed. We will ask again the next time you play.',
};

const IMPORT_TITLE = 'Add your progress';

/** What became of a yes. `result`: `{ result, accountName }`. */
export function paintImportResult(root, { result, accountName }, close) {
  return message(root, IMPORT_TITLE, (IMPORT_RESULTS[result] ?? IMPORT_RESULTS.failed)(accountName), close);
}

/**
 * The import question. An import cannot be undone, so the focus is on the way out that decides nothing:
 * the next visit asks again. Back and Escape do the same.
 * @param {{ accountName: string, summary: string[], accept(): Promise<string>, decline(): Promise<void> }} offer
 * @param {{ close(): void, tell(result: object): void, changed(): void }} actions `tell`: the player went on before the hub had
 * answered. `changed`: the open panel now says something else, so a press meant for the old text must not close it.
 */
export function paintImportQuestion(root, offer, { close, tell, changed }) {
  panel(root, IMPORT_TITLE, IMPORT_TEXT.question(offer),
    '<button class="primary" id="import-accept"></button><button id="import-decline"></button><button id="import-later">Ask me later</button>');
  const accept = root.querySelector('#import-accept'), decline = root.querySelector('#import-decline'), later = root.querySelector('#import-later');
  accept.textContent = IMPORT_TEXT.accept;
  decline.textContent = IMPORT_TEXT.decline;
  let answered = false;
  accept.onclick = async () => {
    if (answered) return;
    answered = true;
    // Not `disabled`: the focus stays here while the hub answers.
    accept.setAttribute('aria-disabled', 'true');
    accept.textContent = 'Adding…';
    decline.remove();
    later.textContent = 'Close';
    const result = { result: await offer.accept().catch(() => 'failed'), accountName: offer.accountName };
    if (!accept.isConnected || root.closest('[hidden]')) return tell(result);
    const focused = root.contains(document.activeElement);
    const next = paintImportResult(root, result, close);
    changed();
    if (focused) next.focus({ preventScroll: true });
  };
  decline.onclick = () => {
    if (answered) return;
    answered = true;
    void offer.decline().catch(() => {});
    close();
  };
  later.onclick = close;
  return later;
}
