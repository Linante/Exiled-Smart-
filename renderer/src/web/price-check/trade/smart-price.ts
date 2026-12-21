/** SmartPrice v1.6: Skill-Level Tier Scaling (+1 vs +2 vs +3..+5),
 * Unmatched Power Premium, Whole-Number Divine Rounding, and 4-Archetype Synergy.
 */
export type Listing = {
  amount: number;
  currency: string;
  account?: string;
  indexed?: string;
  mods?: string[];
};

export type StatRollInput = {
  value?: number | string;
  min?: number | string;
  max?: number | string;
  disabled?: boolean;
};

export type PriceBadge = {
  text: string;
  tone: "synergy" | "good" | "warn";
  tooltip: string;
};

export type Estimate = {
  currency: string;
  count: number;
  excluded: number;
  quick: number;
  recommended: number;
  ambitious: number;
  confidence: "low" | "medium" | "high";
  confidenceTip: string;
  liquidity: "High" | "Moderate" | "Low";
  liquidityTip: string;
  rollTier: string;
  cappedBySuperior: boolean;
  badges: PriceBadge[];
  advice: string;
};

const HIGH_VALUE_PATTERNS: Array<{ rx: RegExp; weight: number }> = [
  { rx: /increased movement speed/i, weight: 2.5 },
  { rx: /to chaos resistance/i, weight: 2.2 },
  { rx: /to all elemental resistances/i, weight: 2.0 },
  { rx: /increased rarity of items found/i, weight: 2.0 },
  { rx: /gain [\d#]+% of damage as extra/i, weight: 2.0 },
  { rx: /critical hit chance|critical damage bonus/i, weight: 1.9 },
  { rx: /increased (attack and cast|attack|cast) speed/i, weight: 1.8 },
  { rx: /to (fire|cold|lightning) resistance/i, weight: 1.75 },
  {
    rx: /maximum life|maximum energy shield|increased energy shield/i,
    weight: 1.7,
  },
  {
    rx: /penetrates [\d#]+% (fire|cold|lightning|elemental) resistance/i,
    weight: 1.85,
  },
  { rx: /gain [\d#]+ rage on hit|maximum rage/i, weight: 1.8 },
  { rx: /increased spell damage/i, weight: 1.6 },
  {
    rx: /damage with bow skills|projectile speed|reload speed|arrows pierce/i,
    weight: 1.6,
  },
  {
    rx: /minions deal [\d#]+% increased damage|minions have [\d#]+% increased/i,
    weight: 1.6,
  },
  {
    rx: /faster start of energy shield recharge|energy shield recharge rate/i,
    weight: 1.55,
  },
  {
    rx: /increased (projectile|area|elemental|melee) damage/i,
    weight: 1.55,
  },
  { rx: /increased (ailment|freeze|shock|ignite) magnitude/i, weight: 1.5 },
  {
    rx: /adds [\d#]+ to [\d#]+ (fire|cold|lightning|chaos|physical) damage/i,
    weight: 1.5,
  },
  { rx: /increased (fire|cold|lightning|chaos|physical) damage/i, weight: 1.5 },
  {
    rx: /increased block chance|increased maximum mana|mana regeneration rate/i,
    weight: 1.45,
  },
  { rx: /recover [\d#]+% of (life|mana) on kill/i, weight: 1.4 },
  {
    rx: /to strength|to dexterity|to intelligence|to all attributes/i,
    weight: 1.15,
  },
];

type Archetype = "attack" | "spell" | "minion" | "universal";
type ElementTag = "fire" | "cold" | "lightning" | "chaos" | "physical";

function classifyModArchetype(rawMod: string): Archetype {
  if (/minion/i.test(rawMod)) return "minion";
  if (/increased attack and cast speed/i.test(rawMod)) return "universal";
  if (
    /spell damage|cast speed|level of (all )?.*spell|mana regeneration|energy shield recharge/i.test(
      rawMod,
    )
  ) {
    return "spell";
  }
  if (
    /attack speed|physical damage|accuracy|bow|crossbow|reload speed|projectile|melee|damage to attacks|rage on hit/i.test(
      rawMod,
    )
  ) {
    return "attack";
  }
  return "universal";
}

function detectDamageElement(rawMod: string): ElementTag | null {
  if (/resistance/i.test(rawMod) && !/penetrates/i.test(rawMod)) return null;
  if (/\bfire\b/i.test(rawMod)) return "fire";
  if (/\bcold\b/i.test(rawMod)) return "cold";
  if (/\blightning\b/i.test(rawMod)) return "lightning";
  if (/\bchaos\b/i.test(rawMod)) return "chaos";
  if (/\bphysical\b/i.test(rawMod)) return "physical";
  return null;
}

function scoreModValue(rawMod: string): number {
  const skillMatch = rawMod.match(/\+?(\d+)\s+to level of (all )?.*skills/i);
  if (skillMatch) {
    const lvl = parseInt(skillMatch[1], 10);
    if (Number.isFinite(lvl) && lvl >= 1) {
      return 2.2 + (lvl - 1) * 1.3;
    }
    return 3.0;
  }
  if (/\+?[\d#]+\s+to level of (all )?.*skills/i.test(rawMod)) {
    return 3.0;
  }

  const spiritMatch = rawMod.match(/\+?(\d+)\s+to spirit/i);
  if (spiritMatch) {
    const sp = parseInt(spiritMatch[1], 10);
    return sp >= 40 ? 2.8 : 2.3;
  }
  if (/\+?[\d#]+\s+to spirit/i.test(rawMod)) {
    return 2.4;
  }

  for (const p of HIGH_VALUE_PATTERNS) {
    if (p.rx.test(rawMod)) return p.weight;
  }
  return 0.65;
}
function computeClusterSynergy(
  mods: readonly string[],
  isJewel = false,
): {
  bonusScore: number;
  badges: PriceBadge[];
} {
  const elMods: Record<ElementTag, string[]> = {
    fire: [],
    cold: [],
    lightning: [],
    chaos: [],
    physical: [],
  };

  const spellSkillsMods: string[] = [];
  const spellSupportMods: string[] = [];
  const meleeSkillsMods: string[] = [];
  const meleeSupportMods: string[] = [];
  const projSkillsMods: string[] = [];
  const projSupportMods: string[] = [];
  const minionMods: string[] = [];
  const critMods: string[] = [];
  const resistMods: string[] = [];
  const defenseMods: string[] = [];
  const movespeedMods: string[] = [];
  const jewelGoodMods: string[] = [];

  for (const m of mods) {
    const el = detectDamageElement(m);
    if (el) elMods[el].push(m);

    if (scoreModValue(m) >= 1.35) {
      jewelGoodMods.push(m);
    }

    if (/\+?[\d#]+\s+to level of (all )?.*spell/i.test(m)) {
      spellSkillsMods.push(m);
    } else if (
      /increased spell damage|increased (attack and )?cast speed|gain [\d#]+% of damage as extra/i.test(
        m,
      )
    ) {
      spellSupportMods.push(m);
    }

    if (/\+?[\d#]+\s+to level of (all )?melee/i.test(m)) {
      meleeSkillsMods.push(m);
    } else if (
      /physical damage|increased attack( and cast)? speed|accuracy|damage to attacks|melee damage/i.test(
        m,
      )
    ) {
      meleeSupportMods.push(m);
    }

    if (/\+?[\d#]+\s+to level of (all )?projectile/i.test(m)) {
      projSkillsMods.push(m);
    } else if (
      /damage with bow skills|projectile speed|reload speed|arrows pierce|increased attack( and cast)? speed|damage to attacks/i.test(
        m,
      )
    ) {
      projSupportMods.push(m);
    }

    if (/minion/i.test(m)) {
      minionMods.push(m);
    }

    if (/critical hit chance|critical damage bonus/i.test(m)) {
      critMods.push(m);
    }

    if (/resistance/i.test(m) && !/penetrates/i.test(m)) {
      resistMods.push(m);
    }

    if (
      /maximum life|maximum energy shield|increased energy shield|increased evasion|increased armour/i.test(
        m,
      )
    ) {
      defenseMods.push(m);
    }

    if (/increased movement speed/i.test(m)) {
      movespeedMods.push(m);
    }
  }
  let bestEl: ElementTag | null = null;
  let bestElList: string[] = [];
  for (const el of Object.keys(elMods) as ElementTag[]) {
    if (elMods[el].length > bestElList.length) {
      bestElList = elMods[el];
      bestEl = el;
    }
  }

  let bonusScore = 0;
  const badges: PriceBadge[] = [];

  if (isJewel) {
    if (jewelGoodMods.length >= 4) {
      bonusScore += 2.2;
      badges.push({
        text: "Jewel 4-Mod Core",
        tone: "synergy",
        tooltip: `All 4 jewel mods are high-value:\n• ${jewelGoodMods.join("\n• ")}`,
      });
    } else if (jewelGoodMods.length === 3) {
      bonusScore += 1.1;
      badges.push({
        text: "Jewel 3-Mod Core",
        tone: "synergy",
        tooltip: `3 strong jewel mods matched:\n• ${jewelGoodMods.join("\n• ")}`,
      });
    } else if (jewelGoodMods.length <= 2 && mods.length >= 3) {
      badges.push({
        text: `${jewelGoodMods.length}/4 Useful`,
        tone: "warn",
        tooltip: `Only ${jewelGoodMods.length} high-value mod(s) found on this jewel:\n• ${jewelGoodMods.join("\n• ") || "None"}`,
      });
    }
  }

  if (bestEl && bestElList.length >= 2) {
    bonusScore += (bestElList.length - 1) * 0.85;
    const elName = bestEl[0].toUpperCase() + bestEl.slice(1);
    badges.push({
      text: `${elName} Synergy`,
      tone: "synergy",
      tooltip: `Matching ${elName} scaling mods:\n• ${bestElList.join("\n• ")}`,
    });
  }

  if (spellSkillsMods.length >= 1 && spellSupportMods.length >= 1) {
    bonusScore += 0.85 * spellSupportMods.length;
    badges.push({
      text: "Spell Core",
      tone: "synergy",
      tooltip: `Spellcaster cluster matched:\n• ${[...spellSkillsMods, ...spellSupportMods].join("\n• ")}`,
    });
  }

  if (meleeSkillsMods.length >= 1 && meleeSupportMods.length >= 1) {
    bonusScore += 0.85 * meleeSupportMods.length;
    badges.push({
      text: "Melee Core",
      tone: "synergy",
      tooltip: `Melee attack cluster matched:\n• ${[...meleeSkillsMods, ...meleeSupportMods].join("\n• ")}`,
    });
  }

  if (projSkillsMods.length >= 1 && projSupportMods.length >= 1) {
    bonusScore += 0.85 * projSupportMods.length;
    badges.push({
      text: "Proj / Bow Core",
      tone: "synergy",
      tooltip: `Bow / Crossbow / Projectile cluster:\n• ${[...projSkillsMods, ...projSupportMods].join("\n• ")}`,
    });
  }

  if (minionMods.length >= 2) {
    bonusScore += 0.85 * (minionMods.length - 1);
    badges.push({
      text: "Minion Core",
      tone: "synergy",
      tooltip: `Minion cluster matched:\n• ${minionMods.join("\n• ")}`,
    });
  }

  const hasCritChance = critMods.some((m) => /critical hit chance/i.test(m));
  const hasCritBonus = critMods.some((m) => /critical damage bonus/i.test(m));
  if (hasCritChance && hasCritBonus) {
    bonusScore += 0.75;
    badges.push({
      text: "Crit Pair",
      tone: "synergy",
      tooltip: `Critical strike pair:\n• ${critMods.join("\n• ")}`,
    });
  }

  if (!isJewel && defenseMods.length >= 2) {
    bonusScore += 0.55;
    badges.push({
      text: "Defense Core",
      tone: "good",
      tooltip: `Strong defensive layers:\n• ${defenseMods.join("\n• ")}`,
    });
  }

  if (resistMods.length >= 2) {
    badges.push({
      text: `${resistMods.length}x Resists`,
      tone: "good",
      tooltip: `Multiple resistances:\n• ${resistMods.join("\n• ")}`,
    });
  }

  if (movespeedMods.length >= 1) {
    badges.push({
      text: "Movespeed",
      tone: "good",
      tooltip: `Movement speed bonus:\n• ${movespeedMods.join("\n• ")}`,
    });
  }

  return { bonusScore, badges };
}
function evaluateSynergy(
  mods: readonly string[],
  isJewel = false,
): {
  multiplier: number;
  isOffMeta: boolean;
  badges: PriceBadge[];
} {
  if (mods.length === 0) return { multiplier: 1, isOffMeta: false, badges: [] };

  let attackCount = 0;
  let spellCount = 0;
  let minionCount = 0;

  for (const m of mods) {
    const arch = classifyModArchetype(m);
    if (arch === "attack") attackCount++;
    else if (arch === "spell") spellCount++;
    else if (arch === "minion") minionCount++;
  }

  const cluster = computeClusterSynergy(mods, isJewel);
  const activeArchetypes = [
    attackCount > 0,
    spellCount > 0,
    minionCount > 0,
  ].filter(Boolean).length;

  if (
    activeArchetypes >= 2 &&
    Math.max(attackCount, spellCount, minionCount) <= 1
  ) {
    return {
      multiplier: 0.88,
      isOffMeta: true,
      badges: [
        ...cluster.badges,
        {
          text: "Mixed Archetypes",
          tone: "warn",
          tooltip:
            "Item mixes conflicting combat archetypes (e.g. Attack + Spell + Minion) without a clear primary build focus.",
        },
      ],
    };
  }

  if (cluster.bonusScore > 0) {
    return {
      multiplier: 1.05,
      isOffMeta: false,
      badges: cluster.badges,
    };
  }

  return { multiplier: 1, isOffMeta: false, badges: cluster.badges };
}

function normalizeMod(text: string): string {
  return text
    .toLowerCase()
    .replace(/[+-]?\d+(\.\d+)?/g, "#")
    .replace(/\s+/g, " ")
    .trim();
}

function scoreFullModSet(mods: readonly string[], isJewel = false): number {
  const base = mods.reduce((acc, m) => acc + scoreModValue(m), 0);
  const synergyBonus = computeClusterSynergy(mods, isJewel).bonusScore;
  return base + synergyBonus;
}

function roundPrice(value: number, currency = ""): number {
  if (/divine/i.test(currency)) {
    return Math.max(1, Math.round(value));
  }
  if (value >= 100) return Math.round(value);
  if (value >= 10) return Math.round(value * 10) / 10;
  return Math.round(value * 100) / 100;
}

function getAgeHours(indexed?: string): number {
  if (!indexed) return 6;
  const ts = Date.parse(indexed);
  if (!Number.isFinite(ts)) return 6;
  return Math.max(0, (Date.now() - ts) / 3_600_000);
}

function getTimeWeight(ageHours: number): number {
  if (ageHours <= 1) return 1.25;
  if (ageHours <= 3) return 1.1;
  if (ageHours <= 12) return 0.95;
  if (ageHours <= 24) return 0.75;
  if (ageHours <= 48) return 0.55;
  return 0.4;
}

function weightedPercentile(
  items: ReadonlyArray<{ value: number; weight: number }>,
  fraction: number,
): number {
  const sorted = [...items].sort((a, b) => a.value - b.value);
  const totalWeight = sorted.reduce((acc, x) => acc + x.weight, 0);
  if (totalWeight <= 0) return sorted[Math.floor(sorted.length / 2)].value;

  const target = totalWeight * fraction;
  let cumulative = 0;
  for (let i = 0; i < sorted.length; i++) {
    const prevCum = cumulative;
    cumulative += sorted[i].weight;
    if (cumulative >= target) {
      if (i === 0) return sorted[0].value;
      const span = cumulative - prevCum;
      const ratio = span > 0 ? (target - prevCum) / span : 0;
      return (
        sorted[i - 1].value + (sorted[i].value - sorted[i - 1].value) * ratio
      );
    }
  }
  return sorted[sorted.length - 1].value;
}

function computeRollQuality(stats?: readonly StatRollInput[]): {
  multiplier: number;
  label: string;
} {
  if (!stats || stats.length === 0) return { multiplier: 1, label: "Standard" };
  const ratios: number[] = [];
  for (const s of stats) {
    if (
      typeof s.value === "number" &&
      typeof s.min === "number" &&
      typeof s.max === "number" &&
      s.max > s.min
    ) {
      const clamped = Math.min(s.max, Math.max(s.min, s.value));
      ratios.push((clamped - s.min) / (s.max - s.min));
    }
  }
  if (ratios.length === 0) return { multiplier: 1, label: "Standard" };
  const avg = ratios.reduce((a, b) => a + b, 0) / ratios.length;
  if (avg >= 0.85) {
    return { multiplier: 1.08, label: `Top rolls (${Math.round(avg * 100)}%)` };
  }
  if (avg >= 0.65) {
    return { multiplier: 1.03, label: `Above avg (${Math.round(avg * 100)}%)` };
  }
  if (avg <= 0.25) {
    return { multiplier: 0.94, label: `Low rolls (${Math.round(avg * 100)}%)` };
  }
  return { multiplier: 1, label: `Average (${Math.round(avg * 100)}%)` };
}
export function estimateSmartPrice(
  listings: readonly Listing[],
  allItemStats?: readonly StatRollInput[],
  myItemMods?: readonly string[],
  isJewel = false,
): Estimate | null {
  const groups = new Map<string, Listing[]>();
  for (const l of listings) {
    if (!Number.isFinite(l.amount) || l.amount <= 0 || !l.currency?.trim()) {
      continue;
    }
    const currency = l.currency.toLowerCase().trim();
    const bucket = groups.get(currency) ?? [];
    bucket.push(l);
    groups.set(currency, bucket);
  }

  const group = [...groups].sort((a, b) => b[1].length - a[1].length)[0];
  if (!group || group[1].length < 5) return null;

  const currencyName = group[0];
  const unique = new Map<string, Listing>();
  for (let i = 0; i < group[1].length; i++) {
    const l = group[1][i];
    const key = l.account?.trim().toLowerCase() || `anonymous-${i}`;
    const old = unique.get(key);
    if (!old || l.amount < old.amount) unique.set(key, l);
  }

  const deduped = [...unique.values()].sort((a, b) => a.amount - b.amount);
  if (deduped.length < 5) return null;

  const myModList = myItemMods ?? [];
  const myNormSet = new Set(myModList.map(normalizeMod));
  const myTotalScore = scoreFullModSet(myModList, isJewel);
  const synergy = evaluateSynergy(myModList, isJewel);

  const analyzed = deduped.map((item) => {
    const lMods = item.mods ?? [];
    const lScore = scoreFullModSet(lMods, isJewel);
    let extraModsScore = 0;
    for (const m of lMods) {
      if (!myNormSet.has(normalizeMod(m))) {
        extraModsScore += scoreModValue(m);
      }
    }
    const deltaScore =
      myModList.length > 0 && lMods.length > 0 ? lScore - myTotalScore : 0;
    return {
      ...item,
      age: getAgeHours(item.indexed),
      modCount: lMods.length,
      extraModsScore,
      deltaScore,
      lScore,
    };
  });

  const anchorIdx = Math.min(
    analyzed.length - 1,
    Math.max(4, Math.floor(analyzed.length * 0.45)),
  );
  const anchor = analyzed[anchorIdx];
  let priceFixedCount = 0;
  const floorFiltered = analyzed.filter((item, idx) => {
    const isMuchCheaper = item.amount < anchor.amount * 0.45;
    const notWeakerMods = item.deltaScore >= -1.0;
    const isStale = item.age >= 2;
    const isBait = idx < 3 && isMuchCheaper && notWeakerMods && isStale;
    if (isBait) priceFixedCount++;
    return !isBait;
  });
  const pool = floorFiltered.length >= 5 ? floorFiltered : analyzed;

  const superiorDeltaThreshold = isJewel ? 1.8 : 2.5;
  const superiorPrices = pool
    .filter(
      (x) => x.deltaScore >= superiorDeltaThreshold && x.extraModsScore >= 2.0,
    )
    .map((x) => x.amount)
    .sort((a, b) => a - b);

  const peerScores = pool
    .filter((x) => x.modCount > 0)
    .map((x) => x.lScore)
    .sort((a, b) => a - b);
  const medianPeerScore =
    peerScores.length > 0
      ? peerScores[Math.floor(peerScores.length / 2)]
      : myTotalScore;
  const myUnmatchedAdvantage =
    myModList.length > 0 && peerScores.length > 0
      ? myTotalScore - medianPeerScore
      : 0;

  let unmatchedPremiumMultiplier = 1.0;
  if (myUnmatchedAdvantage >= 1.8 && superiorPrices.length === 0) {
    const bonusSteps = Math.min(3.5, (myUnmatchedAdvantage - 1.2) / 1.5);
    unmatchedPremiumMultiplier = Math.min(1.4, 1 + bonusSteps * 0.11);
  }

  let freshCount = 0;
  let staleCount = 0;
  const similaritySensitivity = isJewel ? 0.55 : 0.35;
  const weighted = pool.map((item) => {
    if (item.age <= 3) freshCount++;
    if (item.age >= 12) staleCount++;
    let similarityWeight = 1.0;
    if (myModList.length > 0 && item.modCount > 0) {
      const diff = Math.abs(item.deltaScore);
      similarityWeight = 1.25 / (1 + diff * similaritySensitivity);
    }
    return {
      value: item.amount,
      weight: getTimeWeight(item.age) * similarityWeight,
    };
  });

  const p25 = weightedPercentile(weighted, 0.25);
  const p50 = weightedPercentile(weighted, 0.5);
  const p75 = weightedPercentile(weighted, 0.75);

  const spreadRatio = p50 > 0 ? (p75 - p25) / p50 : 1;
  const isSlowMarket = freshCount === 0 && staleCount / pool.length >= 0.8;
  const isUndercutStale = isSlowMarket && spreadRatio > 0.4;

  const rollInfo = computeRollQuality(allItemStats);
  const marketMultiplier = isUndercutStale ? 0.92 : 1.0;
  const combinedMultiplier =
    rollInfo.multiplier *
    synergy.multiplier *
    marketMultiplier *
    unmatchedPremiumMultiplier;

  let quick = roundPrice(
    p25 * Math.min(1.15, combinedMultiplier),
    currencyName,
  );
  let recommended = roundPrice(p50 * combinedMultiplier, currencyName);
  let ambitious = roundPrice(
    p75 *
      (combinedMultiplier >= 1
        ? combinedMultiplier
        : Math.max(0.9, combinedMultiplier)),
    currencyName,
  );

  let cappedBySuperior = false;
  if (superiorPrices.length >= 3) {
    const superiorFloor =
      superiorPrices[Math.floor(superiorPrices.length * 0.25)];
    if (recommended >= superiorFloor) {
      cappedBySuperior = true;
      recommended = roundPrice(superiorFloor * 0.95, currencyName);
      quick = Math.min(quick, roundPrice(recommended * 0.88, currencyName));
      ambitious = Math.min(
        ambitious,
        roundPrice(superiorFloor * 0.99, currencyName),
      );
    }
  }

  const badges: PriceBadge[] = [...synergy.badges];
  if (unmatchedPremiumMultiplier > 1.01) {
    const pctBoost = Math.round((unmatchedPremiumMultiplier - 1) * 100);
    badges.push({
      text: `+${pctBoost}% Unmatched Power`,
      tone: "synergy",
      tooltip: `Your item has stronger total mods (+${myUnmatchedAdvantage.toFixed(1)} score) than listed peers; added +${pctBoost}% quality premium.`,
    });
  }
  if (cappedBySuperior) {
    badges.push({
      text: "Price Capped",
      tone: "warn",
      tooltip: `${superiorPrices.length} listings on trade have stronger unfiltered mods; Suggested price is capped below them.`,
    });
  }
  if (priceFixedCount > 0) {
    badges.push({
      text: `-${priceFixedCount} Bait`,
      tone: "warn",
      tooltip: `Removed ${priceFixedCount} stale bottom listing(s) priced far below comparable items.`,
    });
  }

  const freshShare = freshCount / pool.length;
  const freshPct = Math.round(freshShare * 100);
  const spreadPct = Math.round(spreadRatio * 100);

  const liquidity: "High" | "Moderate" | "Low" = isSlowMarket
    ? "Low"
    : spreadRatio <= 0.35 && freshShare >= 0.3
      ? "High"
      : spreadRatio <= 0.65 || freshShare >= 0.2
        ? "Moderate"
        : "Low";

  const liquidityTip =
    liquidity === "High"
      ? `High Liquidity: ${freshPct}% of listings posted within 3h, tight price spread (${spreadPct}%). Fast turnover expected.`
      : liquidity === "Moderate"
        ? `Moderate Liquidity: ${freshPct}% recent listings (<3h), price spread ${spreadPct}%. Normal sale speed.`
        : `Low Liquidity: only ${freshPct}% recent listings (<3h) or wide price spread (${spreadPct}%). Expect slower sale.`;

  const confidence: "low" | "medium" | "high" = isUndercutStale
    ? "low"
    : pool.length >= 14 && liquidity === "High"
      ? "high"
      : pool.length >= 10 && liquidity !== "Low"
        ? "medium"
        : "low";

  const confidenceTip =
    confidence === "high"
      ? `HIGH Confidence: ${pool.length} valid sellers with tight price consensus and active recent listings.`
      : confidence === "medium"
        ? `MEDIUM Confidence: ${pool.length} valid sellers with moderate price spread. Good baseline estimate.`
        : `LOW Confidence: small sample (${pool.length} sellers), stale market, or wide price spread. Double-check filters.`;

  let advice = "Balanced against comparable mod tiers.";
  if (cappedBySuperior) {
    advice = "Capped below listings with stronger unfiltered mods.";
  } else if (unmatchedPremiumMultiplier > 1.01) {
    advice =
      "Your item beats listed peers in extra mods — price includes quality premium.";
  } else if (isUndercutStale) {
    advice =
      "Slow market with wide undercut spread; price near Quick for faster sale.";
  } else if (synergy.isOffMeta) {
    advice = "Mixed stat archetypes: check niche demand before pricing high.";
  } else if (priceFixedCount > 0) {
    advice = `Filtered ${priceFixedCount} stale lowball/price-fix offer(s).`;
  } else if (liquidity === "Low") {
    advice = "Wide mod/price spread: price near Quick for faster sale.";
  }

  return {
    currency: currencyName,
    count: pool.length,
    excluded: group[1].length - pool.length,
    quick,
    recommended,
    ambitious,
    confidence,
    confidenceTip,
    liquidity,
    liquidityTip,
    rollTier: rollInfo.label,
    cappedBySuperior,
    badges,
    advice,
  };
}
