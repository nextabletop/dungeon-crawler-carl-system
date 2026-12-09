import {
  attackSource, createGrantedAttack, linkedItemIdsToDelete, removeGrantedAttack, setAttackSource,
} from '../rules/item-links.mjs';
import { DEFAULT_ITEM_ICONS, LOOT_BOX_IMAGES, SYSTEM_ID } from '../config.mjs';
import { lootBoxArtwork } from '../rules/loot-boxes.mjs';
import { isTemporaryGearSkill, syncGearSkills } from '../rules/gear-skills.mjs';
import { legacyUpgradeConversion } from '../rules/upgrade-tiers.mjs';
import { prepareInventoryCreation, prepareInventoryUpdates } from '../rules/inventory.mjs';

const inventoryQueues = new WeakMap();

function queueInventoryOperation(actor, operation) {
  const previous = inventoryQueues.get(actor) ?? Promise.resolve();
  const next = previous.then(operation, operation);
  inventoryQueues.set(actor, next);
  const clear = () => {
    if (inventoryQueues.get(actor) === next) inventoryQueues.delete(actor);
  };
  next.then(clear, clear);
  return next;
}

async function syncGearSkillsGuarded(actor) {
  try {
    await syncGearSkills(actor);
  } catch (error) {
    ui.notifications.error(error, { console: true });
  }
}

export default class DCCItem extends foundry.documents.Item {
  static async createDocuments(data = [], operation = {}) {
    const items = operation.parent?.items;
    if (!items || !data.some(source => ['gear', 'weapon'].includes(source.type))) {
      return super.createDocuments(data, operation);
    }
    return queueInventoryOperation(operation.parent,
      () => super.createDocuments(prepareInventoryCreation(data, items.contents), operation));
  }

  static async updateDocuments(updates = [], operation = {}) {
    const items = operation.parent?.items;
    if (!items || !updates.some(update => update['system.slot'] !== undefined || update.system?.slot !== undefined)) {
      return super.updateDocuments(updates, operation);
    }
    return queueInventoryOperation(operation.parent,
      () => super.updateDocuments(prepareInventoryUpdates(updates, items.contents), operation));
  }

  static getDefaultArtwork(itemData) {
    if (itemData.type === 'lootBox') return {
      img: lootBoxArtwork(itemData.system?.tier, game.modules?.get('dungeon-crawler-carl-core-rulebook')?.active === true),
    };
    if (Object.hasOwn(DEFAULT_ITEM_ICONS, itemData.type)) return { img: DEFAULT_ITEM_ICONS[itemData.type] };
    return super.getDefaultArtwork(itemData);
  }

  async setAttackSource(sourceId = '') {
    return setAttackSource(this, sourceId);
  }

  async _preCreate(data, options, user) {
    const allowed = await super._preCreate?.(data, options, user);
    if (allowed === false) return false;
    if (!['skill', 'spell'].includes(this.type)) return allowed;
    const converted = legacyUpgradeConversion(this.system);
    if (converted) this.updateSource({
      'system.upgradeTiers': converted.tiers,
      'system.upgradeNotes': converted.notes,
      'system.upgradesConverted': true,
    });
    return allowed;
  }

  async _onCreate(data, options, userId) {
    await super._onCreate?.(data, options, userId);
    this.parent?.clearAimedAttacks?.();
    if (userId && userId !== game.user.id) return;
    if (!this.parent?.items) return;
    if (!options.dccSkipGrantedAttack) {
      if (this.type === 'weapon') await createGrantedAttack(this);
      if (['skill', 'spell'].includes(this.type) && this.system.isAttack) await createGrantedAttack(this);
      if (this.type === 'gear' && this.flags?.[SYSTEM_ID]?.grantedAttack) await createGrantedAttack(this);
    }
    if (!options.dccSkipGearSkillSync && ['gear', 'skill'].includes(this.type)) await syncGearSkillsGuarded(this.parent);
  }

  async _preUpdate(changed, options, user) {
    const allowed = await super._preUpdate?.(changed, options, user);
    if (allowed === false) return false;
    if (this.type === 'lootBox') {
      if (foundry.utils.hasProperty(changed, 'system.contents') && !user.isGM) {
        ui.notifications.warn(game.i18n.localize('DCC.LootBox.GMContents'));
        return false;
      }
      const tier = foundry.utils.getProperty(changed, 'system.tier');
      const managedArtwork = [DEFAULT_ITEM_ICONS.lootBox, ...Object.values(LOOT_BOX_IMAGES)
        .map(image => `modules/dungeon-crawler-carl-core-rulebook/images/${image}`)];
      if (tier !== undefined && (!Object.hasOwn(changed, 'img') || changed.img === this.img) && managedArtwork.includes(this.img)) {
        changed.img = lootBoxArtwork(tier, game.modules?.get('dungeon-crawler-carl-core-rulebook')?.active === true);
      }
    }
    const rank = foundry.utils.getProperty(changed, 'system.rank');
    if (isTemporaryGearSkill(this) && Number.isFinite(rank) && rank > 0) {
      foundry.utils.setProperty(changed, `flags.${SYSTEM_ID}.temporaryGearSkill`, false);
    }
    return allowed;
  }

  async _onUpdate(changed, options, userId) {
    await super._onUpdate?.(changed, options, userId);
    this.parent?.clearAimedAttacks?.();
    if (userId && userId !== game.user.id) return;
    if (!this.parent?.items) return;
    const isAttack = foundry.utils.getProperty(changed, 'system.isAttack');
    if (isAttack === true) await createGrantedAttack(this);
    else if (isAttack === false) await removeGrantedAttack(this);
    if (!options.dccSkipGearSkillSync
      && ((this.type === 'gear' && foundry.utils.hasProperty(changed, 'system.slot'))
        || (this.type === 'skill' && foundry.utils.hasProperty(changed, 'name')))) {
      await syncGearSkillsGuarded(this.parent);
    }
  }

  async _preDelete(options, user) {
    await super._preDelete?.(options, user);
    if (options.dccLinkedCascade || !this.parent?.deleteEmbeddedDocuments) return;
    if (this.type === 'attack' && ['weapon', 'spell'].includes(attackSource(this, this.parent.items)?.type)) {
      await setAttackSource(this, '');
    }
    const linkedIds = linkedItemIdsToDelete(this, this.parent.items);
    if (linkedIds.length) {
      await this.parent.deleteEmbeddedDocuments('Item', linkedIds, { ...options, dccLinkedCascade: true });
    }
  }

  async _onDelete(options, userId) {
    await super._onDelete?.(options, userId);
    this.parent?.clearAimedAttacks?.();
    if (userId && userId !== game.user.id) return;
    if (!options.dccSkipGearSkillSync && this.parent?.items && ['gear', 'skill'].includes(this.type)) {
      await syncGearSkillsGuarded(this.parent);
    }
  }
}
