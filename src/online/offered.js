// Whether the main menu shows "Race online" at all: only the hub knows, account by account, whether
// online racing is switched on. One plain request, so a page that never races online opens no socket.
// Until the hub has said yes, nothing about online races is on the page.

import { createNakamaClient } from '@metaverse/hub-sdk/core';
import { nakamaUrl } from '../hub/link.js';
import { pageServerKey } from '../hub/serverKey.js';
import { VERSION_RPC } from '../net/hub-lobby.js';

/**
 * False without a hub session, when the switch is off and when the hub does not answer. A page and a
 * hub of different versions still get true: the online menu then says what helps.
 */
export async function onlineOffered(hub, client = createNakamaClient({ serverUrl: nakamaUrl(), serverKey: pageServerKey() })) {
  const token = hub?.link?.api?.getSession?.()?.token;
  if (!token) return false;
  try {
    return (await client.rpc(VERSION_RPC, {}, { token }))?.enabled === true;
  } catch {
    return false;
  }
}

/**
 * Once the hub has answered who is playing: a page that was loaded again in the middle of a room or
 * a race goes back in by itself, and the menu entry shows if the hub offers online races.
 */
export async function offerOnline(hub, { atMenu, resume, forget, show, client }) {
  const link = await hub.ready;
  if (!['connected', 'guest'].includes(link.status)) return;
  if (atMenu()) resume();
  else forget();
  show(await onlineOffered(hub, client));
}
