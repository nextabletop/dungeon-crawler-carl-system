# 2.0

## Issues

#18 | useHotlistItem () Owned spell or item can be passed directly to the use method without restirction of being on the hotlist or not. actor.mjs lines 212-233

#17 | doesnt check to see if the cooldown has expired, spell may be cast again before permitted cooldown has elapsed. actor.mjs combat.mjs

#16 | directDamage() directDamage() does not accept a damage type. Inspected damage application function cant independently resolve the colpete offical damage resistance sequance. health.mjs actor.mjs

#15 | rollAttack needs fixing rollAttack() doesnt resolve the targets defence or detemine degree of success meaning auto hit, auto miss. crit damage die, amazing success bonus damage, near miss, or major failure/crit failure which means it all has to be manually. actor.mjs and combat.mjs

#14 | Iniative calculated wrong Using DEX Mod + D20 instead of DEX + D20 . index.mjs line 28

#13 | No way to assign a weapon to use a particular skill A magic bow (or any weapon for that matter) that is custom made by the GM has no attack generated with it nor a way to tie it back to a skill. This means currently you have to make a custom weapon, a custom attack, and skill. It should simply be the weapon can select what skill it uses, and when equipped it shows in the attack list with all proper modifiers.

#12 | No way to tie damage effect skills or other similar effects to a primary attack Many hand to hand skills offer Damage effect skills as a bonus to either add an effect or more damage. There should be a way to automate this so that when you say use Foot Soldier, you can choose to activate powerful strike or Smush or neither. Especially if you plan on automating damage in the future.

#8 | Lacking a place to record Grinding Hours for Skills and Level up

Grinding is a big way to level up skills in this system and each skill is supposed to be able to record these hours. Grinding also accumulates for level ups and should be somehow represented so you can see how close you are to a level up from grinding.

#7 | No Place to Record Boss Kills or Player Kills Again the system expects you to kill bosses and possibly other crawlers. Player Killer Skulls (both white for regular or gold for top 10 crawlers) should be added Boss Killing stars should be added as well Bronze, Silver, Gold etc Again I understand the paper sheets have limited space, this is a vtt and has more room to add anything a player/gm needs.

#5 | Skills cant grow when reaching higher Ranks Many skills, especially attack skills, require growth of damage dice and and new dice at higher ranks. Sometimes even adding rank dice. Currently there is no way to automate this and each attack will need to be adjusted by hand. This should be changed for a digital version to be automatic. Its almost expected.

#4 | None of the actual Buffs/Debuffs populate the list. None of the actual Buffs/Debuffs populate the list

## Recommendations

| Issue | Recommendation |
| --- | --- |
| #18 Hotlist use | **Leave as-is.** The hotlist is a shortcut, not a permission gate. Owned Items can intentionally be used without appearing there. |
| #17 Cooldowns | **Do.** Cooldowns are currently descriptive text. Add structured round, time, and scene tracking, with an early-use warning and GM override; retain free text for unusual cases. |
| #16 Typed damage | **Do, but as a larger feature.** Current [damage application](../module/rules/health.mjs) handles DR and Health Bar slots, but not damage types. Add typed resistance, vulnerability and immunity, including mixed damage and rule-order tests. |
| #15 Attack outcomes | **Partially done.** Attack rolls snapshot selected targets and immediately show per-target success degrees against Mob static Evade. A Shift-click Difficulty overrides each target's defense; PC targets, other opposed checks and unavailable defenses otherwise remain pending for GM resolution. Hidden or secret tokens remain anonymous and pending; target defenses are not included in chat. Bonus damage and damage application remain manual, with separate attack and damage rolls. |
| #14 Initiative | **Fixed.** Initiative uses 1d20 plus the enhanced Dexterity score, not the Dexterity modifier, per the [Core Rulebook's PvP section](../../dungeon-crawler-carl/foundry/core-rulebook/journal/2_chapter_2:_playing_the_game.html). Ordinary crawler combat does not use initiative. |
| #13 Weapon Skills | **Implemented.** Weapons create linked Attacks. Search existing Skill names or enter a custom name in Weapon defaults; on an Actor, select the owned Skill directly on the Weapon. Missing or ambiguous Skills remain visible until resolved; new unresolved Attacks use Rank 0. Existing manually entered Attack Ranks are preserved. Attacks for Weapons in the Pack remain rollable and show a Stored label. |
| #12 Damage Effects | **Partially done.** Attacks can select compatible Damage Effects. Iron Punch, Powerful Strike, and Smush calculate their damage; Smush requires one target with a verifiable Health Bar at both rolls. Cooldowns, other effects, and non-damage benefits remain manual. |
| #8 Grinding | **Do.** Add separate per-Skill hours and a character-level total, then connect eligible advancement to the existing advancement workflow. Preserve excess-hour allocation, daily limits and GM adjudication. |
| #7 Kill records | **Implemented as manual tracking.** The Achievements tab records Boss kills, crawler kills, and leaderboard-crawler kills. Awarding remains manual. |
| #5 Skill damage growth | **Partially done.** Configured tier dice already apply automatically and combine for display. Some exported Skills, including [Foot Soldier](../../dungeon-crawler-carl/foundry/core-rulebook/items/skills/fvtt-Item-foot-soldier-Rd9dCIbZRAG0EmoB.json), still have upgrade text rather than configured dice; audit and update those targetedly, preserving manual fixes. Other upgrade effects remain manual. |
| #4 Buff list | **No action based on this report alone.** The sheet still has a Buffs & Debuffs list; the note says the reported list was removed. Revisit only with a specific missing effect or reproduction. |

**Suggested order:** #5 content audit, #8 and #7 tracking, then #17 cooldowns. Follow with #12, #15 and #16 as coordinated combat automation.

## Updates

#4 List was removed

#7 Added manual Kill Record counts to the Crawler Achievements tab.

#12 Added Powerful Strike and Smush damage calculations and Smush target eligibility. Powerful Strike supports additive base dice and flat numbers; unsupported expressions are blocked with a warning. Cooldowns remain manual.

#13 Weapon Skill selection and unresolved-Skill warnings added to Weapon sheets; stored Weapon Attacks are labeled.

#14 Initiative changed to 1d20 + enhanced Dexterity, instead of Dexterity modifier.

#15 Attack rolls now show outcomes for selected Mob targets using their static Evade. Shift-click Difficulty overrides the defense for non-hidden targets; PC targets and unsupported defenses otherwise remain pending. Damage remains separate and manual. Covered by automated tests; live Foundry verification is pending.
