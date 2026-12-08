import BaseItemModel from './base-item.mjs';
import { LOOT_BOX_TIERS } from '../../config.mjs';
import { itemContents, str } from '../_fields.mjs';

export default class LootBoxModel extends BaseItemModel {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      tier: str('', { choices: LOOT_BOX_TIERS, blank: true }),
      contents: itemContents(),
    };
  }
}
