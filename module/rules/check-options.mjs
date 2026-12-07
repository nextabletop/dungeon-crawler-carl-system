import { signedFormula } from './combat.mjs';
import { d20Expr } from './vehicle.mjs';

const MODES = new Set(['normal', 'adv', 'dis']);
const CHECK_DIE = /^(1d20|2d20kh1|2d20kl1)(?![a-z0-9])/i;

export function validateCheckOptions(options) {
  if (!options || !MODES.has(options.mode) || !Number.isSafeInteger(options.modifier)
    || (options.difficulty !== null && !Number.isSafeInteger(options.difficulty))) {
    throw new Error('Invalid check options');
  }
  return options;
}

/** Apply an additional advantage or disadvantage to the check's existing mode. */
export function optionFormula(formula, options) {
  validateCheckOptions(options);
  const die = String(formula).match(CHECK_DIE)?.[1]?.toLowerCase();
  if (!die) throw new Error('Roll options require a d20 check');
  const inherent = die === '2d20kh1' ? 1 : die === '2d20kl1' ? -1 : 0;
  const selected = options.mode === 'adv' ? 1 : options.mode === 'dis' ? -1 : 0;
  const total = inherent + selected;
  const mode = total > 0 ? 'adv' : total < 0 ? 'dis' : 'normal';
  return { formula: signedFormula(formula.replace(CHECK_DIE, d20Expr(mode)), options.modifier), mode };
}

/** Core Rulebook check degrees; natural results take precedence over the margin. */
export function checkDegree(total, natural, difficulty) {
  if (natural === 20) return 'criticalSuccess';
  if (natural === 1) return 'criticalFailure';
  const margin = total - difficulty;
  if (margin >= 10) return 'amazingSuccess';
  if (margin >= 0) return 'success';
  if (margin >= -2) return 'nearMiss';
  if (margin >= -9) return 'failure';
  return 'majorFailure';
}
