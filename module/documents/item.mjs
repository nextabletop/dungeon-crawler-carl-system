import {
  createGrantedAttack, linkedItemIdsToDelete, removeGrantedAttack, setAttackSource,
} from '../rules/item-links.mjs';
import { DEFAULT_ITEM_ICONS, SYSTEM_ID } from '../config.mjs';
import { isTemporaryGearSkill, syncGearSkills } from '../rules/gear-skills.mjs';
import { legacyUpgradeConversion } from '../rules/upgrade-tiers.mjs';

async function syncGearSkillsGuarded(actor) {
  try {
    await syncGearSkills(actor);
  } catch (error) {
    ui.notifications.error(error, { console: true });
  }
}

export default class DCCItem extends foundry.documents.Item {
  static getDefaultArtwork(itemData) {
    if (itemData.type === 'achievement') return { img: DEFAULT_ITEM_ICONS.achievement };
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
    if (userId && userId !== game.user.id) return;
    if (!this.parent?.items) return;
    if (!options.dccSkipGrantedAttack) {
      if (['skill', 'spell'].includes(this.type) && this.system.isAttack) await createGrantedAttack(this);
      if (this.type === 'gear' && this.flags?.[SYSTEM_ID]?.grantedAttack) await createGrantedAttack(this);
    }
    if (!options.dccSkipGearSkillSync && ['gear', 'skill'].includes(this.type)) await syncGearSkillsGuarded(this.parent);
  }

  async _preUpdate(changed, options, user) {
    const allowed = await super._preUpdate?.(changed, options, user);
    if (allowed === false) return false;
    const rank = foundry.utils.getProperty(changed, 'system.rank');
    if (isTemporaryGearSkill(this) && Number.isFinite(rank) && rank > 0) {
      foundry.utils.setProperty(changed, `flags.${SYSTEM_ID}.temporaryGearSkill`, false);
    }
    return allowed;
  }

  async _onUpdate(changed, options, userId) {
    await super._onUpdate?.(changed, options, userId);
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
    const linkedIds = linkedItemIdsToDelete(this, this.parent.items);
    if (linkedIds.length) {
      await this.parent.deleteEmbeddedDocuments('Item', linkedIds, { ...options, dccLinkedCascade: true });
    }
  }

  async _onDelete(options, userId) {
    await super._onDelete?.(options, userId);
    if (userId && userId !== game.user.id) return;
    if (!options.dccSkipGearSkillSync && this.parent?.items && ['gear', 'skill'].includes(this.type)) {
      await syncGearSkillsGuarded(this.parent);
    }
  }
}
