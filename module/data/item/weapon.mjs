import BaseItemModel from './base-item.mjs';
import { ITEM_SLOTS } from '../../config.mjs';
import { int, str } from '../_fields.mjs';

export default class WeaponModel extends BaseItemModel {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      quantity: int(1),
      slot: str('pack', { choices: ITEM_SLOTS }),
    };
  }
}
