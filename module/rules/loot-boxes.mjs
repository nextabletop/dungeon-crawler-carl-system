import { DEFAULT_ITEM_ICONS, LOOT_BOX_IMAGES, SYSTEM_ID } from '../config.mjs';
import { isClaimableContent, rewardContentUuids, unlinkedRewardItems } from './achievements.mjs';

const opening = new WeakSet();

export function lootBoxArtwork(tier, coreRulebookAvailable = true) {
  const image = coreRulebookAvailable && LOOT_BOX_IMAGES[tier];
  return image ? `modules/dungeon-crawler-carl-core-rulebook/images/${image}` : DEFAULT_ITEM_ICONS.lootBox;
}

export function canOpenLootBox(item) {
  return item?.type === 'lootBox' && item.parent?.type === 'pc'
    && item.isOwner !== false && item.parent.isOwner !== false;
}

/** Grant all prepared contents before removing the box; preserve it on failure. */
export async function openLootBox(item) {
  if (!canOpenLootBox(item)) throw new Error(game.i18n.localize('DCC.LootBox.CrawlerOnly'));
  if (opening.has(item)) return;
  const actor = item.parent;
  if (actor.items.get(item.id) !== item) throw new Error(game.i18n.localize('DCC.LootBox.NoLongerOwned'));
  opening.add(item);
  const operationId = foundry.utils.randomID();
  try {
    const source = item.system._source ?? item.system;
    const payloads = unlinkedRewardItems(source);
    for (const uuid of rewardContentUuids(source)) {
      const content = await fromUuid(uuid);
      if (!isClaimableContent(content) || content.uuid === item.uuid) {
        throw new Error(game.i18n.format('DCC.ItemSheet.MissingContents', { ids: uuid }));
      }
      payloads.push(game.items.fromCompendium(content, { clearFolder: true, clearOwnership: true, keepId: false }));
    }
    if (!payloads.length) throw new Error(game.i18n.localize('DCC.LootBox.Empty'));
    for (const data of payloads) {
      if (data.system) data.system.linkedItemIds = [];
      data.flags ??= {};
      data.flags[SYSTEM_ID] ??= {};
      data.flags[SYSTEM_ID].lootBoxOpeningId = operationId;
    }
    try {
      const created = await actor.createEmbeddedDocuments('Item', payloads);
      if (created.length !== payloads.length) throw new Error(game.i18n.localize('DCC.LootBox.IncompleteGrant'));
      await item.delete();
      if (actor.items.has(item.id)) throw new Error(game.i18n.localize('DCC.LootBox.RemoveFailed'));
    } catch (error) {
      if (actor.items.has(item.id)) {
        const ids = actor.items.filter(content =>
          content.flags?.[SYSTEM_ID]?.lootBoxOpeningId === operationId).map(content => content.id);
        if (ids.length) {
          try {
            const removed = await actor.deleteEmbeddedDocuments('Item', ids);
            if (removed.length !== ids.length) throw new Error(game.i18n.localize('DCC.LootBox.RollbackFailed'));
          } catch (rollbackError) {
            throw new AggregateError([error, rollbackError], game.i18n.localize('DCC.LootBox.RollbackFailed'));
          }
        }
      }
      throw error;
    }
    ui.notifications.info(game.i18n.format('DCC.LootBox.Opened', {
      name: item.name, count: payloads.length, actor: actor.name,
    }));
  } finally {
    opening.delete(item);
  }
}
