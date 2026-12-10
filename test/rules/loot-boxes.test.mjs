import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canOpenLootBox, lootBoxArtwork, openLootBox } from '../../module/rules/loot-boxes.mjs';
import DCCItem from '../../module/documents/item.mjs';

const makeBox = contents => {
  const items = new Map();
  items.filter = predicate => [...items.values()].filter(predicate);
  const actor = {
    type: 'pc', name: 'Crawler', isOwner: true, items,
    createEmbeddedDocuments: vi.fn(async (_type, data) => data.map((entry, index) => {
      const item = { ...structuredClone(entry), id: `reward${index}` };
      items.set(item.id, item);
      return item;
    })),
    deleteEmbeddedDocuments: vi.fn(async (_type, ids) => ids.map(id => {
      const item = items.get(id);
      items.delete(id);
      return item;
    })),
  };
  const box = {
    id: 'box', uuid: 'Actor.crawler.Item.box', name: 'Silver Earth Box', type: 'lootBox', isOwner: true,
    parent: actor, system: { _source: { contents } },
    delete: vi.fn(async () => { items.delete(box.id); return box; }),
  };
  items.set(box.id, box);
  return { box, actor };
};

beforeEach(() => {
  vi.stubGlobal('game', {
    ...game,
    modules: new Map([['dungeon-crawler-carl-core-rulebook', { active: true }]]),
    items: { fromCompendium: vi.fn(item => structuredClone(item.data)) },
  });
  vi.stubGlobal('fromUuid', vi.fn());
  vi.stubGlobal('ui', { notifications: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } });
});
afterEach(() => vi.unstubAllGlobals());

describe('Loot Box opening', () => {
  it('grants named and linked contents once, clears foreign links, then removes the box', async () => {
    const { box, actor } = makeBox([
      { name: 'Glitter', uuid: '' }, { name: 'Pliers', uuid: 'Item.pliers' },
      { name: '', uuid: 'Item.pliers' }, { name: '  ', uuid: '' },
    ]);
    fromUuid.mockResolvedValue({
      documentName: 'Item', type: 'gear', uuid: 'Item.pliers',
      data: { name: 'Pliers', type: 'gear', system: { quantity: 2, linkedItemIds: ['foreign-attack'] } },
    });
    await Promise.all([openLootBox(box), openLootBox(box)]);
    expect(actor.createEmbeddedDocuments).toHaveBeenCalledOnce();
    expect([...actor.items.values()]).toEqual([
      expect.objectContaining({ name: 'Glitter', type: 'gear', img: 'icons/containers/bags/pouch-simple-brown.webp' }),
      expect.objectContaining({ name: 'Pliers', system: { quantity: 2, linkedItemIds: [] } }),
    ]);
    expect(box.delete).toHaveBeenCalledOnce();
    await expect(openLootBox(box)).rejects.toThrow('DCC.LootBox.NoLongerOwned');
    expect(actor.createEmbeddedDocuments).toHaveBeenCalledOnce();
  });

  it.each([
    [[], 'DCC.LootBox.Empty'],
    [[{ name: 'Glitter' }, { uuid: 'Item.missing' }], 'DCC.ItemSheet.MissingContents'],
  ])('preserves the box and grants nothing when contents are empty or unresolved', async (contents, message) => {
    const { box, actor } = makeBox(contents);
    fromUuid.mockResolvedValue(null);
    await expect(openLootBox(box)).rejects.toThrow(message);
    expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
    expect(box.delete).not.toHaveBeenCalled();
    expect(actor.items.has(box.id)).toBe(true);
    expect(ui.notifications.info).not.toHaveBeenCalled();
  });

  it('rolls back a partially failed grant and permits a retry', async () => {
    const { box, actor } = makeBox([{ name: 'Glitter' }, { name: 'Pliers' }]);
    const create = actor.createEmbeddedDocuments.getMockImplementation();
    actor.createEmbeddedDocuments.mockImplementationOnce(async (type, payloads) => {
      await create(type, payloads.slice(0, 1));
      throw new Error('Grant failed');
    });
    await expect(openLootBox(box)).rejects.toThrow('Grant failed');
    expect([...actor.items.keys()]).toEqual(['box']);
    expect(box.delete).not.toHaveBeenCalled();
    await openLootBox(box);
    expect([...actor.items.values()].map(item => item.name)).toEqual(['Glitter', 'Pliers']);
  });

  it('rolls back granted contents when box deletion fails or is cancelled', async () => {
    const { box, actor } = makeBox([{ name: 'Glitter' }]);
    box.delete.mockResolvedValue(null);
    await expect(openLootBox(box)).rejects.toThrow('DCC.LootBox.RemoveFailed');
    expect([...actor.items.keys()]).toEqual(['box']);
    expect(actor.deleteEmbeddedDocuments).toHaveBeenCalledWith('Item', ['reward0']);
    expect(ui.notifications.info).not.toHaveBeenCalled();
  });

  it('surfaces rollback failures explicitly rather than reporting a successful opening', async () => {
    const { box, actor } = makeBox([{ name: 'Glitter' }]);
    box.delete.mockRejectedValue(new Error('Cannot remove box'));
    actor.deleteEmbeddedDocuments.mockRejectedValue(new Error('Cannot remove reward'));
    await expect(openLootBox(box)).rejects.toThrow(AggregateError);
    expect(actor.items.has(box.id)).toBe(true);
    expect(ui.notifications.info).not.toHaveBeenCalled();
  });

  it('rejects non-Crawlers, unowned boxes and non-owners', async () => {
    const { box, actor } = makeBox([{ name: 'Glitter' }]);
    actor.type = 'mob';
    expect(canOpenLootBox(box)).toBe(false);
    await expect(openLootBox(box)).rejects.toThrow('DCC.LootBox.CrawlerOnly');
    actor.type = 'pc';
    actor.isOwner = false;
    expect(canOpenLootBox(box)).toBe(false);
    box.parent = null;
    expect(canOpenLootBox(box)).toBe(false);
  });
});

describe('Loot Box artwork', () => {
  it('uses the tier artwork and falls back without the Core Rulebook module', async () => {
    expect(DCCItem.getDefaultArtwork({ type: 'lootBox' })).toEqual({
      img: 'icons/containers/chest/chest-reinforced-steel-brown.webp',
    });
    expect(DCCItem.getDefaultArtwork({ type: 'lootBox', system: { tier: 'silver' } })).toEqual({
      img: 'modules/dungeon-crawler-carl-core-rulebook/images/loot_box_-_silver_andrea_tentori_montalto.png',
    });
    expect(lootBoxArtwork('celestial')).toBe('modules/dungeon-crawler-carl-core-rulebook/images/celestial_box.png');
    expect(lootBoxArtwork('silver', false)).toBe('icons/containers/chest/chest-reinforced-steel-brown.webp');
  });

  it('updates managed artwork with the tier, preserving custom artwork', async () => {
    const item = new DCCItem({ type: 'lootBox', img: lootBoxArtwork('silver') });
    const change = { system: { tier: 'gold' }, img: item.img };
    await item._preUpdate(change, {}, game.user);
    expect(change.img).toBe(lootBoxArtwork('gold'));
    item.img = 'custom.webp';
    const custom = { system: { tier: 'celestial' } };
    await item._preUpdate(custom, {}, game.user);
    expect(custom).not.toHaveProperty('img');
  });

  it('rejects non-GM content edits at the Item update boundary', async () => {
    const item = new DCCItem({ type: 'lootBox' });
    const allowed = await item._preUpdate({ system: { contents: [{ name: 'Spoiler' }] } }, {}, { isGM: false });
    expect(allowed).toBe(false);
    expect(ui.notifications.warn).toHaveBeenCalledWith('DCC.LootBox.GMContents');
  });
});
