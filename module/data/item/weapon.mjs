import BaseItemModel from './base-item.mjs';
import { ITEM_SLOTS, STATS } from '../../config.mjs';
import { int, str } from '../_fields.mjs';

export default class WeaponModel extends BaseItemModel {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      quantity: int(1),
      slot: str('rightHand', { choices: ITEM_SLOTS }),
      attackDefaults: new foundry.data.fields.SchemaField({
        skillName: str(),
        stat: str('strength', { choices: ['', ...STATS], blank: true }),
        die: str(),
        damageStat: str('', { choices: ['', ...STATS], blank: true }),
        damageBonus: int(0),
        damageType: str(),
        range: str(),
      }),
    };
  }
}
