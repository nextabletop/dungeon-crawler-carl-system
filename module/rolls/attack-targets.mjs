import { checkDegree } from '../rules/check-options.mjs';

const sizeNumber = value => {
  const text = String(value ?? '').trim().toLowerCase();
  const numeric = /^(?:\d+|[a-z]+\s*\(\s*\d+\s*\))$/.test(text)
    ? Number(text.match(/\d+/)?.[0]) : null;
  if (Number.isSafeInteger(numeric) && numeric > 0) return numeric;
  return ({ t: 1, tiny: 1, s: 2, small: 2, p: 3, petite: 3, m: 4, medium: 4,
    l: 5, large: 5, h: 6, huge: 6, c: 7, colossal: 7, g: 8, gargantuan: 8 })[text] ?? null;
};

/** Require one observable target with the same known game size as the attacker. */
export function skullcrackerEligibility(attacker, targets, user = game.user) {
  const selected = Array.from(targets ?? []);
  if (selected.length !== 1) return 'target';
  const token = selected[0];
  const doc = token?.document;
  const secret = globalThis.CONST?.TOKEN_DISPOSITIONS?.SECRET;
  if (!token?.actor || (!user.isGM && (doc?.hidden || doc?.isSecret
    || (secret !== undefined && doc?.disposition === secret) || token.visible === false))) return 'unavailable';
  const ownSize = sizeNumber(attacker?.system?.size);
  const targetSize = sizeNumber(token.actor.system?.size);
  if (ownSize === null || targetSize === null) return 'unavailable';
  return ownSize === targetSize ? null : 'differentSize';
}

/** Check Smush without exposing the Health Bar of an unobservable target. */
export function smushEligibility(targets, rank, user = game.user) {
  const selected = Array.from(targets ?? []);
  if (selected.length !== 1) return 'target';
  const token = selected[0];
  const doc = token?.document;
  const actor = token?.actor;
  const modes = globalThis.CONST?.TOKEN_DISPLAY_MODES;
  const secret = globalThis.CONST?.TOKEN_DISPOSITIONS?.SECRET;
  const hidden = doc?.hidden || doc?.isSecret || (secret !== undefined && doc?.disposition === secret);
  const barVisible = modes && [modes.ALWAYS, modes.HOVER].includes(doc?.displayBars)
    && [doc?.bar1?.attribute, doc?.bar2?.attribute].includes('healthBar');
  if (!actor || (!user.isGM && (hidden || token.visible === false || (!actor.isOwner && !barVisible)))) return 'unavailable';
  const { healthBarDisplay, healthBarSlots } = actor.system ?? {};
  if (!Number.isFinite(healthBarDisplay) || !Number.isFinite(healthBarSlots)
    || healthBarSlots <= 0 || healthBarDisplay < 0 || healthBarDisplay > healthBarSlots) return 'unavailable';
  const percent = rank >= 15 ? 40 : rank >= 5 ? 30 : 20;
  return healthBarDisplay * 100 <= healthBarSlots * percent ? null : 'aboveThreshold';
}

/** Snapshot selected tokens before any asynchronous roll or document update. */
export function snapshotAttackTargets(autoEvade) {
  const targets = Array.from(game.user.targets ?? []);
  const modes = globalThis.CONST?.TOKEN_DISPLAY_MODES;
  const secret = globalThis.CONST?.TOKEN_DISPOSITIONS?.SECRET;
  return targets.map((token, index) => {
    const doc = token.document;
    const hidden = doc?.hidden || (secret !== undefined && doc?.disposition === secret) || doc?.isSecret;
    const publicName = !hidden && modes && [modes.ALWAYS, modes.HOVER].includes(doc?.displayName);
    const name = publicName && doc?.name
      ? doc.name
      : game.i18n.format('DCC.TargetOutcome.Anonymous', { number: index + 1 });
    const actor = token.actor;
    const difficulty = !hidden && autoEvade && actor?.type === 'mob'
      && Number.isFinite(actor.system?.mobEvade) ? actor.system.mobEvade : null;
    return { name, hidden: Boolean(hidden), difficulty };
  });
}

/** Only labels and outcomes enter the shared chat message, never target defenses. */
export function attackTargetOutcomes(targets, check, manualDifficulty) {
  return targets.map(target => {
    const difficulty = target.hidden ? null : (manualDifficulty ?? target.difficulty);
    const degree = difficulty === null || !check || check.d20 === null
      ? null : checkDegree(check.total, check.d20, difficulty);
    return {
      name: target.name,
      result: game.i18n.localize(degree ? `DCC.RollOptions.Degree.${degree}` : 'DCC.TargetOutcome.Pending'),
    };
  });
}
