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
| #17 Cooldowns | **Deferred.** Cooldowns are currently descriptive text. Later, add structured round, time, and scene tracking, with an early-use warning and GM override; retain free text for unusual cases. |
| #16 Typed damage | **Deferred.** Current [damage application](../module/rules/health.mjs) handles DR and Health Bar slots, but not damage types. Later, add typed resistance, vulnerability and immunity, including mixed damage and rule-order tests. |
| #15 Attack outcomes | **Partially done.** Attack rolls snapshot selected targets and immediately show per-target success degrees against Mob static Evade. A Shift-click Difficulty overrides each target's defense; PC targets, other opposed checks and unavailable defenses otherwise remain pending for GM resolution. Hidden or secret tokens remain anonymous and pending; target defenses are not included in chat. Bonus damage and damage application remain manual, with separate attack and damage rolls. |
| #14 Initiative | **Fixed.** Initiative uses 1d20 plus the enhanced Dexterity score, not the Dexterity modifier, per the [Core Rulebook's PvP section](../../dungeon-crawler-carl/foundry/core-rulebook/journal/2_chapter_2:_playing_the_game.html). Ordinary crawler combat does not use initiative. |
| #13 Weapon Skills | **Implemented.** Weapons create linked Attacks. Search existing Skill names or enter a custom name in Weapon defaults; on an Actor, select the owned Skill directly on the Weapon. Missing or ambiguous Skills remain visible until resolved; new unresolved Attacks use Rank 0. Existing manually entered Attack Ranks are preserved. Attacks for Weapons in the Pack remain rollable and show a Stored label. |
| #12 Damage Effects | **Partially done.** Attacks can select compatible Damage Effects. Iron Punch, Powerful Strike, Smush, and Skullcracker calculate their damage in both packs. Smush requires one target with a verifiable Health Bar; Skullcracker requires one observable target of the same known size at both rolls. Cooldowns and non-damage benefits remain manual. |
| #8 Grinding | **Deferred.** Add separate per-Skill hours and a character-level total, then connect eligible advancement to the existing advancement workflow. Preserve excess-hour allocation, daily limits and GM adjudication. |
| #7 Kill records | **Implemented as manual tracking.** The Achievements tab records Boss kills, crawler kills, and leaderboard-crawler kills. Awarding remains manual. |
| #5 Skill damage growth | **Partially done.** Configured base and Rank damage dice apply automatically and combine for display. The Core Rulebook and Starter Set packs were audited; remaining gaps are listed below. |
| #4 Buff list | **No action based on this report alone.** The sheet still has a Buffs & Debuffs list; the note says the reported list was removed. Revisit only with a specific missing effect or reproduction. |

### #8 Grinding — Deferred

- Consider this feature if advancement and creation support is added in the future.

- Add a **Log Grinding** action on the Crawler sheet to record actual and productive hours, with an optional Neighborhood Map or Borough Field Guide bonus.
- Allocate credited hours across Skills and show each Skill's progress toward its current Rank. On reaching the threshold, immediately roll its Skill Advancement Check, including applicable penalties; allocate excess hours to other Skills. Track completed attempts to prevent another attempt for that Skill on the same day, whether the check succeeds or fails.
- Track total grinding hours separately toward the Crawler's current Level. When eligible, award a pending Level; allow the GM to identify the sole lowest-Level party member for the 1d2 Level roll.
- Provide a manual **New Day** control instead of assuming Foundry world time matches the table's calendar. Prompt for Endurance checks for each actual hour beyond five in a day, while leaving outcomes and grinding complications to the GM. Support GM adjudication of Passive Skill exceptions and Advancement Check modifiers.
- **Resolve before implementation:** The [grinding rules](../../dungeon-crawler-carl/foundry/core-rulebook/journal/3_chapter_3:_character_creation.html#grinding) say to clear grinding-level progress when the Crawler levels up, but the current system queues Levels until a saferoom. Define when to reset progress and prevent duplicate pending awards.

### #5 Skill damage growth audit

- The packs configure most unconditional base-damage increases. The corresponding damage tiers were synchronized to 48 existing Skill exports; other content was preserved. The Starter Set generally contains only Rank 5 upgrades.
- The Core Rulebook's Bow Rank 10 and Slingshot Ranks 10 and 15 include their additional Rank damage dice. Rank damage dice can be configured on any Skill or Spell upgrade.
- Audited both Spell packs and configured the printed base-damage upgrades for 22 Core Rulebook Attack Spells and 12 Starter Set Attack Spells, plus Wall of Fire's upgrade fields. Dirt Clod and Rise, Dead Minion! also have their unconditional Rank damage dice configured. Structured Skill and Spell tier descriptions omit damage already represented by their fields.
- Rank upgrades now use only structured fields. Legacy upgrade text was migrated in both modules' Item and Actor packs, the Starter Set Adventure, and the matching JSON exports. Existing world Items and Actors were not migrated; check them before switching to 2.0.
- Conditional or indirect Spell damage remains manual, including Magic Missile's variable Mana cost and Rank 15 multiplier, Shock Treatment's delayed damage, and bonuses to other Attacks from Astral Paw, Bang Bro, and Fire Fingers. Wall of Fire is not currently an Attack and has no automatically generated Attack roll.
- Skullcracker checks the selected target's size. Aiming can be selected on a ranged Attack: it rolls with Disadvantage, adds Aiming Rank to the check, and adds its damage dice after a successful matching check. A resolvable Mob Evade or Shift-click Difficulty is required. Set Attack Type to Ranged when the linked Skill has no printed ranged trait. Aiming with Spell casts or Powerful Strike is not supported. The successful check is consumed by the damage roll and must be repeated after a reload or an Actor or owned Item update.
- Needle adds 1d4 base damage at Ranks 5 and 15; its conditional back-attack multiplier remains manual. Ambush remains unchanged and manual. Other non-damage tier benefits remain manual.

### Starter Set Crawlers

- The 12 Adventure Crawlers were synchronized with the reviewed Actor compendium copies. Existing world documents and the separately maintained Crawler JSON exports were not updated by this synchronization.

**Suggested order:** #5 remaining damage growth, followed by #12 and #15 as coordinated combat automation. #8 grinding, #16 typed damage, and #17 cooldowns are deferred.

## Updates

#4 List was removed

#7 Added manual Kill Record counts to the Crawler Achievements tab.

#5 Audited Skill damage growth in both packs and synchronized configured damage tiers to the corresponding exports.

#12 Added Powerful Strike, Smush, and Skullcracker damage calculations and target eligibility. Powerful Strike supports additive base dice and flat numbers; unsupported expressions are blocked with a warning. Cooldowns and Skullcracker's Debuffs remain manual.

#5 Added Aiming damage on successful ranged attacks and configured Aiming and Skullcracker in both packs.

#13 Weapon Skill selection and unresolved-Skill warnings added to Weapon sheets; stored Weapon Attacks are labeled.

#14 Initiative changed to 1d20 + enhanced Dexterity, instead of Dexterity modifier.

#15 Attack rolls now show outcomes for selected Mob targets using their static Evade. Shift-click Difficulty overrides the defense for non-hidden targets; PC targets and unsupported defenses otherwise remain pending. Damage remains separate and manual. Covered by automated tests; live Foundry verification is pending.
