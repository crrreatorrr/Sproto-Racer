// needs hub-sdk 0.17.0
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { createHubSdk } from '@metaverse/hub-sdk/core';
import { usableHere } from '@metaverse/hub-sdk/inventory';
import { createMockHub } from '@metaverse/hub-sdk/mock';
import { createItemBook } from '../src/hub/items.js';
import { kartItemsKey } from '../src/kart-items.js';
import { answers, held, signedOut, visit, wearInPlaza, withCatalog } from './mock-visit.js';

// The item list on the SDK's mock hub: the real SDK, its real refusals, and the hub's own catalog.

const NOTHING = { trail: null, passenger: null, decal: null };
const wear = (more) => ({ ...NOTHING, ...more });
const RACER_ITEMS = ['hpos_speed_trail', 'pet_kennel_pup', 'pet_scrapjaw', 'marina_anchor'];
const slotOf = (view, slot) => view.slots.find((row) => row.slot === slot);
const ids = (rows) => rows.map((row) => row.id);
const reads = (hub) => hub.calls('inventory.get').length;

/** A player who owns `owned`, with the panel open. */
async function opened(owned = RACER_ITEMS, options = {}) {
  const hub = createMockHub(options);
  for (const id of owned) hub.player().give(id);
  const here = await visit(hub), book = createItemBook();
  book.follow(here.link);
  await book.open();
  return { hub, book, ...here };
}

let warn;
beforeEach(() => { warn = mock.method(console, 'warn', () => {}); });
afterEach(() => mock.restoreAll());

describe('what the kart wears', () => {
  it('has a model for every item that the catalog lets a kart wear', async () => {
    const { api } = await opened([]);
    const { defs } = await api.getInventory();
    const forKarts = [...defs.values()].flatMap((def) => {
      const slot = usableHere(def, 'sproto-racer', false)?.slot;
      return slot in NOTHING ? [[slot, def.id]] : [];
    });
    assert.ok(forKarts.length >= RACER_ITEMS.length);
    assert.deepEqual(forKarts.filter(([slot, id]) => kartItemsKey({ [slot]: id }) !== id), []);
  });

  it('comes from `init`, without a read, and only for the slots of a kart', async () => {
    const hub = createMockHub();
    for (const id of ['hpos_speed_trail', 'pet_scrapjaw', 'marina_anchor']) hub.player().give(id);
    // A trail worn in the plaza also shows in this game.
    await wearInPlaza(hub, 'hub', 'trail', 'hpos_speed_trail');
    await wearInPlaza(hub, 'sproto-racer', 'passenger', 'pet_scrapjaw');
    await wearInPlaza(hub, 'sproto', 'staff_look', 'marina_anchor');
    const { link } = await visit(hub), book = createItemBook();
    assert.deepEqual(book.worn(), NOTHING);
    book.follow(link);
    assert.deepEqual(book.worn(), wear({ trail: 'hpos_speed_trail', passenger: 'pet_scrapjaw' }));
    await answers();
    assert.equal(reads(hub), 0);
  });

  it('is gone at once without a session and with another account, and stays when only the session has ended', async () => {
    const hub = createMockHub();
    hub.player().give('hpos_speed_trail');
    await wearInPlaza(hub, 'sproto-racer', 'trail', 'hpos_speed_trail');
    const { link } = await visit(hub), book = createItemBook(), trail = wear({ trail: 'hpos_speed_trail' });
    book.follow(link);
    book.follow({ ...link, profile: null, ended: { reason: 'expired', savesContinue: true } });
    assert.deepEqual(book.worn(), trail);
    assert.equal(book.available(), false);
    // The same player, on a link that is new but not another visit.
    book.follow(link);
    assert.deepEqual(book.worn(), trail);

    const other = await visit(hub, { player: 'nova' });
    book.follow(other.link);
    assert.deepEqual(book.worn(), NOTHING);
    book.follow(link);
    assert.deepEqual(book.worn(), trail);
    for (const status of ['offline', 'error', 'connecting']) {
      book.follow(link);
      book.follow(signedOut({ status }));
      assert.deepEqual(book.worn(), NOTHING, status);
    }
  });

  it('keeps looks in competitive play and drops a perk there, once the catalog is known', async () => {
    const hub = createMockHub();
    for (const id of ['hpos_speed_trail', 'pet_kennel_pup']) hub.player().give(id);
    await wearInPlaza(hub, 'sproto-racer', 'trail', 'hpos_speed_trail');
    await wearInPlaza(hub, 'sproto-racer', 'passenger', 'pet_kennel_pup');
    const { link, api } = await visit(hub), book = createItemBook();
    const asPerk = (def) => ({ ...def, uses: { ...def.uses, 'sproto-racer': { ...def.uses['sproto-racer'], kind: 'perk' } } });
    book.follow({ ...link, api: withCatalog(api, { pet_kennel_pup: asPerk }) });
    const both = wear({ trail: 'hpos_speed_trail', passenger: 'pet_kennel_pup' });
    assert.deepEqual(book.worn({ competitive: true }), both);
    await book.open();
    assert.deepEqual(book.worn({ competitive: true }), wear({ trail: 'hpos_speed_trail' }));
    assert.deepEqual(book.worn(), both);
  });
});

describe('the list of items', () => {
  it('has the three slots with what the player owns, in the words of the hub', async () => {
    const { book, hub } = await opened(['hpos_speed_trail', 'pet_kennel_pup', 'pet_scrapjaw', 'racer_racing_stripes']);
    const view = book.view();
    assert.equal(view.state, 'ready');
    assert.deepEqual(view.slots, [
      { slot: 'trail', chosen: null, items: [{ id: 'hpos_speed_trail', name: 'Speed Trail', text: 'A speed trail behind your kart.' }] },
      { slot: 'passenger', chosen: null, items: [
        { id: 'pet_kennel_pup', name: 'Kennel Pup', text: 'Rides in your kart.' }, { id: 'pet_scrapjaw', name: 'Scrapjaw', text: 'Rides in your kart.' }] },
      { slot: 'decal', chosen: null, items: [] },
    ]);
    assert.deepEqual(view.toEarn, [{ id: 'marina_anchor', name: 'Marina Anchor', text: 'An anchor on your kart.', howTo: 'Clear stage 1, Tidebreak Marina, alone or online.' }]);
    assert.equal(reads(hub), 1);
    // They do nothing on a kart, but this is the game that gives them.
    assert.deepEqual(view.own, [{ id: 'racer_racing_stripes', name: 'Racing Stripes', text: 'Use it in HPOS10I, NOBU: Saviour Dog and Sproto Arcade.' }]);
    assert.equal(view.title, '');
  });

  it("tells how to earn this game's own reward while it can be won here, and not to a guest", async () => {
    const lists = [];
    for (const [guest, online] of [[false, true], [false, false], [true, true]]) {
      const { link } = await visit(createMockHub({ player: { guest } })), book = createItemBook({ ownToEarn: () => online });
      book.follow(link);
      await book.open();
      assert.deepEqual(book.view().own, []);
      lists.push(book.view().toEarn.filter((item) => item.id === 'racer_racing_stripes'));
    }
    assert.deepEqual(lists, [[{
      id: 'racer_racing_stripes', name: 'Racing Stripes', text: 'Use it in HPOS10I, NOBU: Saviour Dog and Sproto Arcade.', howTo: 'Win an online race in Sproto Racer.',
    }], [], []]);
  });

  it("leaves this game's own reward out while it is 18+, not out yet or no longer given", async () => {
    for (const [change, own, earn] of [[{ mature: true }, 0, 0], [{ status: 'unreleased' }, 1, 0], [{ status: 'retired' }, 1, 0], [{}, 1, 1]]) {
      const seen = [];
      for (const has of [true, false]) {
        const hub = createMockHub();
        if (has) hub.player().give('racer_racing_stripes');
        const { link, api } = await visit(hub), book = createItemBook();
        book.follow({ ...link, api: withCatalog(api, { racer_racing_stripes: (def) => ({ ...def, ...change }) }) });
        await book.open();
        seen.push(has ? book.view().own.length : ids(book.view().toEarn).filter((id) => id === 'racer_racing_stripes').length);
      }
      assert.deepEqual(seen, [own, earn], JSON.stringify(change));
    }
  });

  it('tells how to earn only what is live, may be shown and can be won by this player', async () => {
    const changes = {
      hpos_speed_trail: (def) => ({ ...def, name: 'Comet Trail' }),
      pet_kennel_pup: (def) => ({ ...def, status: 'unreleased' }),
      pet_scrapjaw: (def) => ({ ...def, mature: true }),
      marina_anchor: (def) => ({ ...def, signedInOnly: true }),
    };
    const lists = {};
    for (const [who, player] of Object.entries({ guest: { guest: true }, account: {}, adult: { matureOk: true } })) {
      const { link, api } = await visit(createMockHub({ player })), book = createItemBook();
      book.follow({ ...link, api: withCatalog(api, changes) });
      await book.open();
      lists[who] = book.view().toEarn.map((item) => item.name);
    }
    assert.deepEqual(lists, { guest: ['Comet Trail'], account: ['Marina Anchor', 'Comet Trail', 'Racing Stripes'], adult: ['Marina Anchor', 'Comet Trail', 'Scrapjaw', 'Racing Stripes'] });
  });

  it('never shows an 18+ item without the yes of the account, worn or not', async () => {
    for (const matureOk of [false, true]) {
      const hub = createMockHub({ player: { matureOk } });
      hub.player().give('pet_scrapjaw');
      await wearInPlaza(hub, 'sproto-racer', 'passenger', 'pet_scrapjaw');
      const { link, api } = await visit(hub), book = createItemBook();
      book.follow({ ...link, api: withCatalog(api, { pet_scrapjaw: (def) => ({ ...def, mature: true }) }) });
      await book.open();
      assert.deepEqual(ids(slotOf(book.view(), 'passenger').items), matureOk ? ['pet_scrapjaw'] : []);
      assert.equal(book.worn().passenger, matureOk ? 'pet_scrapjaw' : null);
    }
  });

  it('takes an 18+ item off again when the account has taken back its yes', async () => {
    const hub = createMockHub({ player: { matureOk: true } });
    hub.player().give('pet_scrapjaw');
    const { link, api } = await visit(hub), book = createItemBook();
    const catalog = withCatalog(api, { pet_scrapjaw: (def) => ({ ...def, mature: true }) });
    let taken = false;
    book.follow({ ...link, api: { ...catalog, getInventory: async () => ({ ...await catalog.getInventory(), ...(taken ? { matureOk: false } : {}) }) } });
    await book.open();
    await book.wear('passenger', 'pet_scrapjaw');
    assert.equal(book.worn().passenger, 'pet_scrapjaw');
    taken = true;
    await book.open();
    assert.deepEqual([ids(slotOf(book.view(), 'passenger').items), book.worn().passenger], [[], null]);
  });

  it('is read when the panel opens: once each time, also when two ask together', async () => {
    const { hub, book, link } = await opened();
    for (let i = 0; i < 5; i += 1) book.follow(link);
    await answers();
    assert.equal(reads(hub), 1);
    await Promise.all([book.open(), book.open()]);
    assert.equal(reads(hub), 2);
    // The panel shows the list it has while it asks again.
    const asking = book.open();
    assert.equal(book.view().state, 'ready');
    await asking;
  });

  it('is read for a player whose sign-in ends while the panel is open', async () => {
    const hub = createMockHub(), book = createItemBook();
    hub.player().give('pet_scrapjaw');
    book.follow(signedOut({ status: 'connecting', settled: false }));
    await book.open();
    assert.equal(book.view().state, 'loading');
    book.follow((await visit(hub)).link);
    await answers();
    assert.equal(book.view().state, 'ready');
    assert.deepEqual(ids(slotOf(book.view(), 'passenger').items), ['pet_scrapjaw']);
  });
});

describe('hubs and sessions without items', () => {
  it('asks for a sign-in without a session, and says when one has ended', async () => {
    const { book, link, hub } = await opened();
    book.follow({ ...link, ended: { reason: 'superseded', savesContinue: true } });
    assert.deepEqual([book.view().state, book.view().ended, book.available()], ['signin', true, false]);
    await book.wear('trail', 'hpos_speed_trail');
    await book.open();
    book.follow(signedOut());
    assert.deepEqual([book.view().state, book.view().ended], ['signin', false]);
    await book.open();
    assert.equal(reads(hub), 1);
    assert.equal(hub.calls('loadout.equip').length, 0);
  });

  it('works on a hub from before the items, and with an SDK from before them', async () => {
    const hub = createMockHub({ features: [] }), { link } = await visit(hub), book = createItemBook();
    const { getInventory, equipItem, supports, ...older } = link.api;
    for (const api of [link.api, older]) {
      book.follow({ ...link, api });
      assert.equal(book.available(), false);
      assert.equal(book.view().state, 'unsupported');
      await book.open();
      await book.wear('trail', null);
      assert.deepEqual(book.worn(), NOTHING);
    }
    assert.equal(hub.calls('inventory.get').length + hub.calls('loadout.equip').length, 0);
  });

  it('works on a hub that has only the items', async () => {
    const { book } = await opened(['hpos_speed_trail'], { features: ['items.v1', 'rewards.v1'] });
    assert.equal(book.available(), true);
    await book.wear('trail', 'hpos_speed_trail');
    assert.equal(book.worn().trail, 'hpos_speed_trail');
  });

  it('asks the hub when `init` could not read what it can do', async () => {
    for (const [features, state] of [[undefined, 'ready'], [[], 'unsupported']]) {
      const hub = createMockHub({ features });
      hub.fail('profile.get', 'offline', 1);
      const { link } = await visit(hub), book = createItemBook();
      assert.equal(link.profile.items, undefined, 'the test needs an unread profile');
      book.follow(link);
      assert.equal(book.view().state, 'loading');
      await book.open();
      assert.equal(book.view().state, state);
    }
  });

  it('says that a read failed, and keeps the last list when there is one', async () => {
    const hub = createMockHub(), { link } = await visit(hub), book = createItemBook();
    hub.player().give('hpos_speed_trail');
    book.follow(link);
    hub.fail('inventory.get', { error: 'inventory_unavailable' });
    await book.open();
    assert.equal(book.view().state, 'failed');
    const again = book.open();
    assert.deepEqual([book.view().state, book.view().retrying], ['loading', true]);
    await again;
    assert.deepEqual([book.view().state, book.view().retrying, book.view().notice], ['ready', false, null]);
    hub.fail('inventory.get', 'timeout');
    await book.open();
    assert.deepEqual([book.view().state, book.view().notice?.reason], ['ready', 'old']);
    assert.deepEqual(ids(slotOf(book.view(), 'trail').items), ['hpos_speed_trail']);
  });
});

describe('an answer without a catalog', () => {
  it('is a failed read: the last list and the looks stay', async () => {
    const hub = createMockHub(), { link, api } = await visit(hub);
    hub.player().give('hpos_speed_trail');
    // What the SDK answers once it has no session, a moment before the page hears that it ended.
    const empty = { ...api, getInventory: async () => createHubSdk(hub.page('sproto-racer').env).getInventory() };
    assert.equal((await empty.getInventory()).catalogVersion, '');
    const early = createItemBook();
    early.follow({ ...link, api: empty });
    await early.open();
    assert.equal(early.view().state, 'failed');

    const book = createItemBook();
    book.follow(link);
    await book.open();
    await book.wear('trail', 'hpos_speed_trail');
    book.follow({ ...link, api: empty });
    await book.open();
    assert.deepEqual([book.view().state, book.view().notice?.reason], ['ready', 'old']);
    assert.deepEqual(ids(slotOf(book.view(), 'trail').items), ['hpos_speed_trail']);
    assert.equal(book.worn().trail, 'hpos_speed_trail');
    book.follow({ ...link, api: empty, ended: { reason: 'expired', savesContinue: true } });
    assert.deepEqual([book.view().state, book.view().ended], ['signin', true]);
  });

  it('is a failed read as well when the player seems to own nothing, not even the starter items', async () => {
    const { book, api, link } = await opened();
    await book.wear('trail', 'hpos_speed_trail');
    book.follow({ ...link, api: { ...api, getInventory: async () => ({ ...await api.getInventory(), items: [] }) } });
    await book.open();
    assert.deepEqual([book.view().state, book.view().notice?.reason], ['ready', 'old']);
    assert.equal(book.worn().trail, 'hpos_speed_trail');
  });

  it('is not the same as a session that is over, which the error code says before the link does', async () => {
    const { hub, book, link } = await opened();
    await book.wear('trail', 'hpos_speed_trail');
    hub.fail('inventory.get', 'session_closed', 1);
    await book.open();
    assert.equal(link.ended, null, 'the link has not heard of it yet');
    assert.equal(book.view().state, 'signin');
    assert.equal(book.worn().trail, 'hpos_speed_trail');
  });
});

describe('wearing an item', () => {
  it('shows at once, is stored for this game, and is still there on the next visit', async () => {
    const { hub, book, page } = await opened();
    let seen = 0;
    const stop = book.subscribe(() => { seen += 1; });
    const done = book.wear('trail', 'hpos_speed_trail');
    assert.equal(book.worn().trail, 'hpos_speed_trail');
    assert.equal(slotOf(book.view(), 'trail').chosen, 'hpos_speed_trail');
    assert.equal(seen, 1);
    await done;
    assert.equal(book.view().notice, null);
    stop();
    const [{ body }] = hub.calls('loadout.equip');
    assert.deepEqual([body.target, body.slot, body.itemId], ['sproto-racer', 'trail', 'hpos_speed_trail']);
    assert.equal((await visit(hub, { page: page.reload() })).profile.worn.trail, 'hpos_speed_trail');

    // None is stored as well, so that nothing from the plaza shows here.
    await wearInPlaza(hub, 'hub', 'trail', 'hpos_speed_trail');
    await book.wear('trail', null);
    assert.equal((await visit(hub, { page: page.reload() })).profile.worn.trail, undefined);
  });

  it('is not undone by an old `init` answer or by a read that was asked before it', async () => {
    const { book, link } = await opened();
    await book.wear('trail', 'hpos_speed_trail');
    book.follow({ ...link });
    assert.equal(book.worn().trail, 'hpos_speed_trail');

    // The hub answers this read before the choice, and the answer arrives after it.
    let arrive;
    const slow = { ...link.api, async getInventory() { const found = await link.api.getInventory(); await new Promise((done) => { arrive = done; }); return found; } };
    book.follow({ ...link, api: slow });
    const reading = book.open();
    await answers();
    await book.wear('passenger', 'pet_scrapjaw');
    arrive();
    await reading;
    assert.deepEqual(book.worn(), wear({ trail: 'hpos_speed_trail', passenger: 'pet_scrapjaw' }));
  });

  it('sends nothing for what is worn already, not owned, or does not fit', async () => {
    const { hub, book } = await opened(['hpos_speed_trail', 'duel_warlock_robe']);
    for (const [slot, id] of [['trail', null], ['trail', 'pet_scrapjaw'], ['passenger', 'hpos_speed_trail'], ['passenger', 'pet_scrapjaw'], ['outfit', 'duel_warlock_robe'], ['decal', 'nonsense']]) {
      await book.wear(slot, id);
    }
    assert.equal(hub.calls('loadout.equip').length, 0);
    assert.deepEqual(book.worn(), NOTHING);
  });

  it('goes back to the stored row when the hub refuses, and says why', async () => {
    for (const reason of ['not_owned', 'bad_slot', 'stale_seq']) {
      const { hub, book, link, api } = await opened();
      await book.wear('passenger', 'pet_kennel_pup');
      const slots = { passenger: 'pet_kennel_pup', decal: 'marina_anchor' };
      book.follow({ ...link, api: { ...api, equipItem: async () => ({ ok: false, v: 1, target: 'sproto-racer', slots, seq: 1, updatedAt: 0, reason }) } });
      await wearInPlaza(hub, 'sproto-racer', 'decal', 'marina_anchor');
      const pressed = book.wear('passenger', 'pet_scrapjaw');
      assert.equal(book.worn().passenger, 'pet_scrapjaw');
      await pressed;
      assert.deepEqual(book.view().notice, { reason, name: 'Scrapjaw' });
      assert.equal(book.worn().passenger, 'pet_kennel_pup', reason);
      assert.equal(book.worn().decal, 'marina_anchor', 'what another page changed');
      // The next press starts without the old message.
      const next = book.wear('trail', 'hpos_speed_trail');
      assert.equal(book.view().notice, null);
      await next;
    }
  });

  it('takes what another page chose when that choice is newer', async () => {
    const { hub, book } = await opened();
    await wearInPlaza(hub, 'sproto-racer', 'passenger', 'pet_kennel_pup', 60_000);
    await book.wear('passenger', 'pet_scrapjaw');
    assert.deepEqual(book.view().notice, { reason: 'stale_seq', name: 'Scrapjaw' });
    assert.equal(book.worn().passenger, 'pet_kennel_pup');
    await book.wear('passenger', 'pet_scrapjaw');
    assert.deepEqual([book.worn().passenger, book.view().notice], ['pet_scrapjaw', null]);
  });

  it('reads the list again when the hub says that the item is gone', async () => {
    const { hub, book, link, api } = await opened();
    const without = { ...api, equipItem: async () => ({ ok: false, v: 1, target: 'sproto-racer', slots: {}, seq: 1, updatedAt: 0, reason: 'not_owned' }),
      async getInventory() { const found = await api.getInventory(); return { ...found, items: found.items.filter((item) => item.id !== 'pet_scrapjaw') }; } };
    book.follow({ ...link, api: without });
    await book.wear('passenger', 'pet_scrapjaw');
    assert.equal(reads(hub), 2);
    assert.deepEqual(ids(slotOf(book.view(), 'passenger').items), ['pet_kennel_pup']);
    assert.equal(book.view().notice.reason, 'not_owned');
  });

  it('lets the last press win, whatever becomes of the ones before it', async () => {
    const { book, link, api } = await opened();
    const slow = held(api, 'equipItem');
    book.follow({ ...link, api: slow.api });
    const first = book.wear('passenger', 'pet_kennel_pup'), second = book.wear('passenger', 'pet_scrapjaw'), trail = book.wear('trail', 'hpos_speed_trail');
    await slow.release();
    await first;
    assert.deepEqual(book.worn(), wear({ passenger: 'pet_scrapjaw', trail: 'hpos_speed_trail' }));
    assert.equal(book.view().notice, null);
    await slow.release();
    await slow.release();
    await Promise.all([second, trail]);
    assert.deepEqual(book.worn(), wear({ passenger: 'pet_scrapjaw', trail: 'hpos_speed_trail' }));
  });

  it('asks what is worn when no answer comes: stored after all, or not', async () => {
    const { hub, book } = await opened();
    hub.fail('loadout.equip', 'lost_answer');
    await book.wear('trail', 'hpos_speed_trail');
    assert.deepEqual([book.worn().trail, book.view().notice], ['hpos_speed_trail', null]);
    hub.fail('loadout.equip', 'offline');
    await book.wear('passenger', 'pet_scrapjaw');
    assert.deepEqual([book.worn().passenger, book.view().notice], [null, { reason: 'unsaved', name: 'Scrapjaw' }]);
    // Offline altogether.
    hub.fail('*', 'offline', 9);
    await book.wear('trail', null);
    assert.deepEqual([book.worn().trail, book.view().notice.reason], ['hpos_speed_trail', 'unsaved']);
  });

  it('asks for a sign-in when the hub says that the session is over', async () => {
    const { hub, book } = await opened();
    await book.wear('trail', 'hpos_speed_trail');
    // The player opens a game somewhere else.
    await hub.enter('sproto-racer');
    await book.wear('passenger', 'pet_scrapjaw');
    assert.deepEqual([book.view().state, book.view().ended], ['signin', true]);
    assert.deepEqual(book.worn(), wear({ trail: 'hpos_speed_trail' }));
  });

  it('ignores every answer for an account that has left', async () => {
    const { hub, book, link, api } = await opened();
    const slowEquip = held(api, 'equipItem'), slowRead = held(slowEquip.api, 'getInventory');
    book.follow({ ...link, api: slowRead.api });
    const waiting = [book.wear('trail', 'hpos_speed_trail'), book.open()];
    // The next player owns the same trail, and does not wear it.
    hub.player('nova').give('hpos_speed_trail');
    book.follow((await visit(hub, { player: 'nova' })).link);
    await answers();
    await slowEquip.release();
    await slowRead.release();
    await Promise.all(waiting);
    assert.deepEqual(book.worn(), NOTHING);
    assert.deepEqual(ids(book.view().slots.flatMap((row) => row.items)), ['hpos_speed_trail']);
    assert.equal(book.view().notice, null);
  });
});

describe('the title', () => {
  it('has the name from the hub, with one read after the sign-in', async () => {
    const hub = createMockHub();
    hub.player().give('fighter_duelist_title');
    await wearInPlaza(hub, 'hub', 'title', 'fighter_duelist_title');
    const { link } = await visit(hub), book = createItemBook();
    let seen = 0;
    book.subscribe(() => { seen += 1; });
    book.follow(link);
    assert.equal(book.title(), '');
    const before = seen;
    await answers();
    assert.equal(book.title(), 'Duelist');
    assert.ok(seen > before, 'the page is told when the name is there');
    book.follow(link);
    await answers();
    assert.equal(reads(hub), 1);
    // The session has ended, and the player is still the Duelist. Another account is not.
    book.follow({ ...link, profile: null, ended: { reason: 'expired', savesContinue: true } });
    assert.equal(book.title(), 'Duelist');
    book.follow(signedOut());
    assert.equal(book.title(), '');
  });

  it('needs no read without one, and a read that failed is not a failed panel', async () => {
    const plain = createMockHub(), bare = createItemBook();
    bare.follow((await visit(plain)).link);
    await answers();
    assert.deepEqual([bare.title(), reads(plain)], ['', 0]);

    const hub = createMockHub();
    hub.player().give('fighter_duelist_title');
    await wearInPlaza(hub, 'hub', 'title', 'fighter_duelist_title');
    const { link } = await visit(hub), book = createItemBook();
    hub.fail('inventory.get', 'offline');
    book.follow(link);
    await answers();
    book.follow(link);
    await answers();
    assert.deepEqual([book.title(), reads(hub), book.view().state, book.view().retrying], ['', 1, 'loading', false]);
    await book.open();
    assert.equal(book.title(), 'Duelist');
    assert.equal(book.view().title, 'Duelist');
  });
});

it('a listener that fails does not stop the others', async () => {
  const { book, link } = await opened();
  let told = 0;
  book.subscribe(() => { throw new Error('broken'); });
  book.subscribe(() => { told += 1; });
  book.follow(link);
  assert.equal(told, 1);
  assert.equal(warn.mock.callCount() > 0, true);
});
