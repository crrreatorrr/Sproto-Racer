// @vitest-environment-options { "url": "http://127.0.0.1:5320/?mute=1&quality=low&shadows=off" }
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { $, answers, dismissStory, key, leaveRace, overlay, preparePage, startRace, step } from './page-stand-ins.js';

// The page while the vendored hub SDK is older than 0.17.0: it plays as before, and shows nothing that
// such an SDK cannot do. Goes away with src/hub/sdk-next.js.

const page = vi.hoisted(() => ({ handle: null }));
vi.mock('three', async (importOriginal) => (await import('./page-stand-ins.js')).withFakeRenderer(await importOriginal()));
vi.mock('../src/hub/sdk-next.js', () => ({
  beginHubVisit: undefined, announceEarned: undefined, usableHere: undefined, SESSION_ENDED_TEXT: undefined, IMPORT_TEXT: undefined, SDK_NEXT: false,
}));
vi.mock('../src/hub/boot.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, bootHub: () => (page.handle ??= real.bootHub({ api: null })) };
});

beforeAll(async () => {
  preparePage();
  localStorage.clear();
  await import('../src/main.js');
  dismissStory();
  await answers();
  step(2);
});
afterAll(() => vi.unstubAllGlobals());

describe('the page on an older hub SDK', () => {
  it('shows no sign-in button and no items', () => {
    expect($('hub-account').textContent).toMatch(/^Not signed in/);
    expect($('hub-signin').hidden).toBe(true);
    expect($('open-items').hidden).toBe(true);
    expect(overlay()).toBe('');
  });

  it('says nothing about a session that ended, except in the account line', () => {
    page.handle.link.noteSessionError({ code: 'session_closed' });
    step(3);
    expect(overlay()).toBe('');
    // There is no button here that signs in, so the line says where to do it.
    expect($('hub-account').textContent).toBe('Hub session ended. Open the game from the hub again · saves on this browser');
    expect($('hub-signin').hidden).toBe(true);
  });

  it('says what to do about a link that did not work', async () => {
    const { hubChipText } = await import('../src/hub/account.js');
    const { messageFor } = await import('../src/online/messages.js');
    expect(hubChipText({ status: 'error', failure: 'link', owner: 'device', sync: 'local' })).toBe('Hub sign-in link expired or already used. Open the game from the hub again · saves on this browser');
    expect(messageFor('signin_link').text).toBe('Hub sign-in link expired or already used. Open the game from the hub again.');
  });

  it('opens the hub where a newer SDK signs in', async () => {
    const { onlineScreenHtml } = await import('../src/online/screens.js');
    const { messageFor } = await import('../src/online/messages.js');
    const screen = document.createElement('div');
    screen.innerHTML = onlineScreenHtml({ screen: 'blocked', message: messageFor('session_closed') });
    expect([...screen.querySelectorAll('button')].map((button) => button.textContent)).toEqual(['Open the hub', 'Back']);
  });

  it('races as before', () => {
    startRace();
    step(30);
    expect($('game').hidden).toBe(false);
    leaveRace();
    expect($('lobby').hidden).toBe(false);
    key('Escape');
  });
});
