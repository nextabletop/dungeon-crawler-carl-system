/** Prepare tiers using the same effective Rank on every sheet. */
export const upgradeTierRows = system => {
  const source = system._source ?? system;
  const rank = Number.isFinite(system.derived?.rankEffective) ? system.derived.rankEffective : source.rank;
  const tiers = source.upgradeTiers ?? [];
  return tiers.map((tier, index) => ({
    ...tier, rankDamageDice: tier.rankDamageDice ?? 0, index, unlocked: rank >= tier.rank,
  }));
};
