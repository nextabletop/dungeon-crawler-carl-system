import BaseItemModel from './base-item.mjs';
import { bool, html, str, itemContents } from '../_fields.mjs';

/**
 * An Achievement (Core Rulebook Appendix 3): the announcement text, its
 * Reward line, and named reward contents a GM can optionally link to Items.
 *  - `reward`: the "Reward:" line as rich text.
 *  - `contents`: reward names with optional Item UUIDs.
 *  - `claimed`: an owned copy's rewards were already added to the
 *    Crawler's inventory.
 *  - `source`: where the achievement is printed (e.g. "Appendix 3 Achievements").
 */
export default class AchievementModel extends BaseItemModel {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      reward: html(),
      contents: itemContents(),
      claimed: bool(false),
      source: str(),
    };
  }
}
