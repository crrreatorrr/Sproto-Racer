import { beginHubVisit } from '@metaverse/hub-sdk/core';
import { HUB_GAME_ID } from './config.js';
import { hubPageUrl } from './link.js';

/**
 * How this page load began. `src/main.js` imports this module before all others: a player who comes
 * back from signing in gets the address they left (`?quality=`, `#g=low`) put back here, and the rest
 * of the page reads that address while it loads. `init` takes the ticket later.
 */
export const hubVisit = beginHubVisit(HUB_GAME_ID, { hubUrl: hubPageUrl() });
