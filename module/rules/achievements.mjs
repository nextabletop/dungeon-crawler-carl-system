/** Achievement reward rules (pure; the item sheet and PC sheet use them). */
import { DEFAULT_ITEM_ICONS } from '../config.mjs';

/** Non-blank reward content UUIDs, deduplicated in source order. */
export function rewardContentUuids(system) {
  const seen = new Set();
  for (const entry of system?.contents ?? []) {
    const uuid = entry?.uuid?.trim();
    if (uuid) seen.add(uuid);
  }
  return [...seen];
}

/** Unlinked, named rewards become ordinary inventory Gear Items. */
export function unlinkedRewardItems(system) {
  return (system?.contents ?? [])
    .filter(entry => !entry.uuid?.trim() && entry.name?.trim())
    .map(entry => ({ name: entry.name.trim(), type: 'gear', img: DEFAULT_ITEM_ICONS.gear }));
}

/**
 * Whether an Achievement's rewards can be claimed: it is owned by a
 * Crawler, has at least one named or linked content, and was not already claimed.
 * Reads SOURCE data so a pending sheet edit cannot enable a double claim.
 */
export function canClaimRewards(item) {
  if (item?.type !== 'achievement' || item.parent?.type !== 'pc') return false;
  const source = item.system?._source ?? item.system;
  return !source.claimed && (rewardContentUuids(source).length > 0 || unlinkedRewardItems(source).length > 0);
}

/** Item types an Achievement may link as reward contents. */
export function isClaimableContent(item) {
  return item?.documentName === 'Item' && !['achievement', 'race', 'class'].includes(item.type);
}
