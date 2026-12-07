import { HTML_TEXT_MAX, htmlToText } from './card.mjs';

/** Prepare tiers using the same effective Rank and legacy conversion on every sheet. */
export const upgradeTierRows = system => {
  const source = system._source ?? system;
  const rank = Number.isFinite(system.derived?.rankEffective) ? system.derived.rankEffective : source.rank;
  const tiers = legacyUpgradeConversion(system)?.tiers ?? source.upgradeTiers ?? [];
  return tiers.map((tier, index) => ({
    ...tier, rankDamageDice: tier.rankDamageDice ?? 0, index, unlocked: rank >= tier.rank,
  }));
};

/**
 * Convert legacy upgrade text without overwriting authored tiers. The original
 * HTML remains stored on the item, including formatting the text fields cannot represent.
 */
export function legacyUpgradeConversion(system) {
  const source = system?._source ?? system;
  if (!source || source.upgradesConverted || !source.upgrades) return null;
  const currentTiers = Array.from(source.upgradeTiers ?? []);
  const notes = source.upgradeNotes ?? '';
  if (source.upgrades.length > HTML_TEXT_MAX) {
    return { tiers: currentTiers, notes };
  }
  const text = htmlToText(source.upgrades);
  const parsedTiers = [];
  const extra = [];
  let tier;
  for (const line of text.split('\n').filter(Boolean)) {
    const match = /^rank\s+(\d+)\s*[:\u2013\u2014-]\s*(.*)$/i.exec(line);
    if (match && Number.isSafeInteger(Number(match[1])) && Number(match[1]) > 0) {
      tier = { rank: Number(match[1]), description: match[2] };
      parsedTiers.push(tier);
    } else if (tier) {
      tier.description = [tier.description, line].filter(Boolean).join('\n');
    } else {
      extra.push(line);
    }
  }
  const tiers = currentTiers.map(entry => ({ ...entry }));
  for (const parsed of parsedTiers) {
    const existing = tiers.find(entry => entry.rank === parsed.rank);
    if (!existing) tiers.push(parsed);
    else if (!existing.description?.trim()) existing.description = parsed.description;
    else if (existing.description.trim() !== parsed.description.trim()) {
      extra.push(`Rank ${parsed.rank}: ${parsed.description}`);
    }
  }
  return { tiers, notes: [notes, ...extra].filter(Boolean).join('\n') };
}

/** Complex formatting remains accessible in the retained original HTML. */
export function needsOriginalUpgradeText(html) {
  return typeof html === 'string' && (html.length > HTML_TEXT_MAX
    || /<\/?(?!p\b|strong\b|b\b)[a-z][^>]*>/i.test(html)
    || /@\w+\[/.test(html));
}
