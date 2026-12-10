import { describe, it, expect } from 'vitest';
import { rewardContentUuids, unlinkedRewardItems, canClaimRewards, isClaimableContent } from '../../module/rules/achievements.mjs';

describe('rewardContentUuids', () => {
  it('returns non-blank UUIDs deduplicated in order', () => {
    expect(rewardContentUuids({ contents: [
      { uuid: 'Item.a' }, { uuid: '' }, { uuid: ' ' }, { uuid: 'Item.b' }, { uuid: 'Item.a' },
    ] })).toEqual(['Item.a', 'Item.b']);
  });

  it('handles missing contents', () => {
    expect(rewardContentUuids({})).toEqual([]);
    expect(rewardContentUuids(undefined)).toEqual([]);
  });

  it('separates linked rewards from manually named Gear rewards and skips blank rows', () => {
    const system = { contents: [
      { name: 'A bucket of pink glitter', uuid: '' },
      { name: 'My reward', uuid: 'Item.a' },
      { name: 'A pair of pliers' },
      { name: '   ', uuid: '' },
    ] };
    expect(rewardContentUuids(system)).toEqual(['Item.a']);
    expect(unlinkedRewardItems(system)).toEqual([
      { name: 'A bucket of pink glitter', type: 'gear', img: 'icons/containers/bags/pouch-simple-brown.webp' },
      { name: 'A pair of pliers', type: 'gear', img: 'icons/containers/bags/pouch-simple-brown.webp' },
    ]);
    expect(canClaimRewards({ type: 'achievement', parent: { type: 'pc' }, system })).toBe(true);
    expect(canClaimRewards({
      type: 'achievement', parent: { type: 'pc' },
      system: { contents: [{ name: 'A bucket of pink glitter', uuid: '' }] },
    })).toBe(true);
  });
});

describe('canClaimRewards', () => {
  const achievement = (overrides = {}) => ({
    type: 'achievement',
    parent: { type: 'pc' },
    system: { _source: { claimed: false, contents: [{ uuid: 'Item.a' }] } },
    ...overrides,
  });

  it('allows an unclaimed owned achievement with linked contents', () => {
    expect(canClaimRewards(achievement())).toBe(true);
  });

  it('rejects unowned, non-Crawler, claimed, and empty-content achievements', () => {
    expect(canClaimRewards(achievement({ parent: null }))).toBe(false);
    expect(canClaimRewards(achievement({ parent: { type: 'mob' } }))).toBe(false);
    expect(canClaimRewards(achievement({ system: { _source: { claimed: true, contents: [{ uuid: 'Item.a' }] } } }))).toBe(false);
    expect(canClaimRewards(achievement({ system: { _source: { claimed: false, contents: [{ uuid: '' }] } } }))).toBe(false);
    expect(canClaimRewards({ ...achievement(), type: 'gear' })).toBe(false);
  });

  it('reads SOURCE data so a pending claimed edit cannot enable a double claim', () => {
    const item = achievement();
    item.system.claimed = false;
    item.system._source.claimed = true;
    expect(canClaimRewards(item)).toBe(false);
  });
});

describe('isClaimableContent', () => {
  it('accepts ordinary Items and rejects achievements, races, classes and non-Items', () => {
    expect(isClaimableContent({ documentName: 'Item', type: 'gear' })).toBe(true);
    expect(isClaimableContent({ documentName: 'Item', type: 'weapon' })).toBe(true);
    expect(isClaimableContent({ documentName: 'Item', type: 'achievement' })).toBe(false);
    expect(isClaimableContent({ documentName: 'Item', type: 'race' })).toBe(false);
    expect(isClaimableContent({ documentName: 'Item', type: 'class' })).toBe(false);
    expect(isClaimableContent({ documentName: 'Actor', type: 'pc' })).toBe(false);
    expect(isClaimableContent(null)).toBe(false);
  });
});
