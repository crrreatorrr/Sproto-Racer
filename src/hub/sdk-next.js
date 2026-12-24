import * as sdk from '@metaverse/hub-sdk';

/**
 * What the game uses from the hub SDK that comes after the vendored one ("Hub account" in the README
 * names it). Until that is vendored these names are undefined and `SDK_NEXT` is false: the page then has
 * no sign-in button, no import question and no items, and the tests that need it skip themselves
 * (`tests/sdk-next-gate.js`). After that this file and the gate can go: import the names from the SDK.
 */
export const beginHubVisit = sdk.beginHubVisit;
export const announceEarned = sdk.announceEarned;
export const usableHere = sdk.usableHere;
export const SESSION_ENDED_TEXT = sdk.SESSION_ENDED_TEXT;
export const IMPORT_TEXT = sdk.IMPORT_TEXT;

export const SDK_NEXT = typeof beginHubVisit === 'function';
