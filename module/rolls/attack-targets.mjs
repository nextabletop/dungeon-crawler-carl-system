import { checkDegree } from '../rules/check-options.mjs';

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
