/** SmartPrice v0.6: Smooth, stable local pricing engine.
 * Eliminates erratic price jumps when toggling search filters by anchoring
 * item power to full parsed item mods and using continuous similarity weights.
 */
export type Listing = {
  amount: number
  currency: string
  account?: string
  indexed?: string
  mods?: string[]
}

export type StatRollInput = {
  value?: number | string
  min?: number | string
  max?: number | string
  disabled?: boolean
}

export type Estimate = {
  currency: string
  count: number
  excluded: number
  quick: number
  recommended: number
  ambitious: number
  confidence: 'low' | 'medium' | 'high'
  liquidity: 'High' | 'Moderate' | 'Low'
  rollTier: string
  cappedBySuperior: boolean
  advice: string
}

const HIGH_VALUE_PATTERNS: Array<{ rx: RegExp; weight: number }> = [
  { rx: /\+\d+\s+to level of all/i, weight: 3.0 },
  { rx: /increased movement speed/i, weight: 2.5 },
  { rx: /\+\d+\s+to spirit/i, weight: 2.4 },
  { rx: /to chaos resistance/i, weight: 2.2 },
  { rx: /to all elemental resistances/i, weight: 2.0 },
  { rx: /increased rarity of items found/i, weight: 2.0 },
  { rx: /gain \d+% of damage as extra/i, weight: 2.0 },
  { rx: /critical hit chance|critical damage bonus/i, weight: 1.9 },
  { rx: /increased attack speed|increased cast speed/i, weight: 1.8 },
  { rx: /to (fire|cold|lightning) resistance/i, weight: 1.75 },
  { rx: /maximum life|maximum energy shield|increased energy shield/i, weight: 1.6 },
  { rx: /to strength|to dexterity|to intelligence|to all attributes/i, weight: 1.1 },
]

type Archetype = 'attack' | 'spell' | 'minion' | 'universal'

function classifyModArchetype(rawMod: string): Archetype {
  if (/minion/i.test(rawMod)) return 'minion'
  if (/spell damage|cast speed|level of all spell|mana regeneration/i.test(rawMod)) return 'spell'
  if (/attack speed|physical damage|accuracy|bow|melee|projectile attack/i.test(rawMod)) return 'attack'
  return 'universal'
}

function evaluateSynergy(mods: readonly string[]): {
  multiplier: number
  isOffMeta: boolean
  label: string
} {
  if (mods.length === 0) return { multiplier: 1, isOffMeta: false, label: '' }

  let attackCount = 0
  let spellCount = 0
  let minionCount = 0

  for (const m of mods) {
    const arch = classifyModArchetype(m)
    if (arch === 'attack') attackCount++
    else if (arch === 'spell') spellCount++
    else if (arch === 'minion') minionCount++
  }

  const activeArchetypes = [attackCount > 0, spellCount > 0, minionCount > 0].filter(Boolean).length

  if (activeArchetypes >= 2 && Math.max(attackCount, spellCount, minionCount) <= 1) {
    return {
      multiplier: 0.88,
      isOffMeta: true,
      label: 'Mixed archetypes',
    }
  }

  return { multiplier: 1, isOffMeta: false, label: '' }
}

function normalizeMod(text: string): string {
  return text.toLowerCase().replace(/[+-]?\d+(\.\d+)?/g, '#').replace(/\s+/g, ' ').trim()
}

function scoreModValue(rawMod: string): number {
  for (const p of HIGH_VALUE_PATTERNS) {
    if (p.rx.test(rawMod)) return p.weight
  }
  return 0.7
}

function roundPrice(value: number): number {
  if (value >= 100) return Math.round(value)
  if (value >= 10) return Math.round(value * 10) / 10
  return Math.round(value * 100) / 100
}

function getAgeHours(indexed?: string): number {
  if (!indexed) return 6
  const ts = Date.parse(indexed)
  if (!Number.isFinite(ts)) return 6
  return Math.max(0, (Date.now() - ts) / 3_600_000)
}

function getTimeWeight(ageHours: number): number {
  if (ageHours <= 1) return 1.25
  if (ageHours <= 3) return 1.1
  if (ageHours <= 12) return 0.95
  if (ageHours <= 24) return 0.75
  if (ageHours <= 48) return 0.55
  return 0.4
}

function weightedPercentile(
  items: ReadonlyArray<{ value: number; weight: number }>,
  fraction: number,
): number {
  const sorted = [...items].sort((a, b) => a.value - b.value)
  const totalWeight = sorted.reduce((acc, x) => acc + x.weight, 0)
  if (totalWeight <= 0) return sorted[Math.floor(sorted.length / 2)].value

  const target = totalWeight * fraction
  let cumulative = 0
  for (let i = 0; i < sorted.length; i++) {
    const prevCum = cumulative
    cumulative += sorted[i].weight
    if (cumulative >= target) {
      if (i === 0) return sorted[0].value
      const span = cumulative - prevCum
      const ratio = span > 0 ? (target - prevCum) / span : 0
      return sorted[i - 1].value + (sorted[i].value - sorted[i - 1].value) * ratio
    }
  }
  return sorted[sorted.length - 1].value
}

function computeRollQuality(stats?: readonly StatRollInput[]): {
  multiplier: number
  label: string
} {
  if (!stats || stats.length === 0) return { multiplier: 1, label: 'Standard' }
  const ratios: number[] = []
  for (const s of stats) {
    if (
      typeof s.value === 'number' &&
      typeof s.min === 'number' &&
      typeof s.max === 'number' &&
      s.max > s.min
    ) {
      const clamped = Math.min(s.max, Math.max(s.min, s.value))
      ratios.push((clamped - s.min) / (s.max - s.min))
    }
  }
  if (ratios.length === 0) return { multiplier: 1, label: 'Standard' }
  const avg = ratios.reduce((a, b) => a + b, 0) / ratios.length
  if (avg >= 0.85) return { multiplier: 1.08, label: `Top rolls (${Math.round(avg * 100)}%)` }
  if (avg >= 0.65) return { multiplier: 1.03, label: `Above avg (${Math.round(avg * 100)}%)` }
  if (avg <= 0.25) return { multiplier: 0.94, label: `Low rolls (${Math.round(avg * 100)}%)` }
  return { multiplier: 1, label: `Average (${Math.round(avg * 100)}%)` }
}
export function estimateSmartPrice(
  listings: readonly Listing[],
  allItemStats?: readonly StatRollInput[],
  myItemMods?: readonly string[],
): Estimate | null {
  const groups = new Map<string, Listing[]>()
  for (const l of listings) {
    if (!Number.isFinite(l.amount) || l.amount <= 0 || !l.currency?.trim()) continue
    const currency = l.currency.toLowerCase().trim()
    const bucket = groups.get(currency) ?? []
    bucket.push(l)
    groups.set(currency, bucket)
  }

  const group = [...groups].sort((a, b) => b[1].length - a[1].length)[0]
  if (!group || group[1].length < 5) return null

  const unique = new Map<string, Listing>()
  for (let i = 0; i < group[1].length; i++) {
    const l = group[1][i]
    const key = l.account?.trim().toLowerCase() || `anonymous-${i}`
    const old = unique.get(key)
    if (!old || l.amount < old.amount) unique.set(key, l)
  }

  const deduped = [...unique.values()].sort((a, b) => a.amount - b.amount)
  if (deduped.length < 5) return null

  const myModList = myItemMods ?? []
  const myNormSet = new Set(myModList.map(normalizeMod))
  const myTotalScore = myModList.reduce((acc, m) => acc + scoreModValue(m), 0)
  const synergy = evaluateSynergy(myModList)

  const analyzed = deduped.map((item) => {
    const lMods = item.mods ?? []
    const lScore = lMods.reduce((acc, m) => acc + scoreModValue(m), 0)
    let extraModsScore = 0
    for (const m of lMods) {
      if (!myNormSet.has(normalizeMod(m))) {
        extraModsScore += scoreModValue(m)
      }
    }
    const deltaScore = myModList.length > 0 && lMods.length > 0 ? lScore - myTotalScore : 0
    return {
      ...item,
      age: getAgeHours(item.indexed),
      modCount: lMods.length,
      extraModsScore,
      deltaScore,
    }
  })

  const anchorIdx = Math.min(analyzed.length - 1, Math.max(4, Math.floor(analyzed.length * 0.45)))
  const anchor = analyzed[anchorIdx]
  let priceFixedCount = 0
  const floorFiltered = analyzed.filter((item, idx) => {
    const isMuchCheaper = item.amount < anchor.amount * 0.45
    const notWeakerMods = item.deltaScore >= -1.0
    const isStale = item.age >= 2
    const isBait = idx < 3 && isMuchCheaper && notWeakerMods && isStale
    if (isBait) priceFixedCount++
    return !isBait
  })
  const pool = floorFiltered.length >= 5 ? floorFiltered : analyzed

  const superiorPrices = pool
    .filter((x) => x.deltaScore >= 2.5 && x.extraModsScore >= 2.5)
    .map((x) => x.amount)
    .sort((a, b) => a - b)

  let freshCount = 0
  let staleCount = 0
  const weighted = pool.map((item) => {
    if (item.age <= 3) freshCount++
    if (item.age >= 12) staleCount++
    let similarityWeight = 1.0
    if (myModList.length > 0 && item.modCount > 0) {
      const diff = Math.abs(item.deltaScore)
      similarityWeight = 1.25 / (1 + diff * 0.35)
    }
    return {
      value: item.amount,
      weight: getTimeWeight(item.age) * similarityWeight,
    }
  })

  const p25 = weightedPercentile(weighted, 0.25)
  const p50 = weightedPercentile(weighted, 0.5)
  const p75 = weightedPercentile(weighted, 0.75)

  const spreadRatio = p50 > 0 ? (p75 - p25) / p50 : 1
  const isSlowMarket = freshCount === 0 && staleCount / pool.length >= 0.8
  const isUndercutStale = isSlowMarket && spreadRatio > 0.4

  const rollInfo = computeRollQuality(allItemStats)
  const marketMultiplier = isUndercutStale ? 0.92 : 1.0
  const combinedMultiplier = rollInfo.multiplier * synergy.multiplier * marketMultiplier

  let quick = roundPrice(p25 * Math.min(1.02, combinedMultiplier))
  let recommended = roundPrice(p50 * combinedMultiplier)
  let ambitious = roundPrice(
    p75 * (combinedMultiplier >= 1 ? combinedMultiplier : Math.max(0.9, combinedMultiplier)),
  )

  let cappedBySuperior = false
  if (superiorPrices.length >= 3) {
    const superiorFloor = superiorPrices[Math.floor(superiorPrices.length * 0.25)]
    if (recommended >= superiorFloor) {
      cappedBySuperior = true
      recommended = roundPrice(superiorFloor * 0.95)
      quick = Math.min(quick, roundPrice(recommended * 0.88))
      ambitious = Math.min(ambitious, roundPrice(superiorFloor * 0.99))
    }
  }

  const freshShare = freshCount / pool.length
  const liquidity: 'High' | 'Moderate' | 'Low' =
    isSlowMarket
      ? 'Low'
      : spreadRatio <= 0.35 && freshShare >= 0.3
        ? 'High'
        : spreadRatio <= 0.65 || freshShare >= 0.2
          ? 'Moderate'
          : 'Low'

  const confidence: 'low' | 'medium' | 'high' =
    isUndercutStale
      ? 'low'
      : pool.length >= 14 && liquidity === 'High'
        ? 'high'
        : pool.length >= 10 && liquidity !== 'Low'
          ? 'medium'
          : 'low'

  let advice = 'Balanced against comparable mod tiers.'
  if (cappedBySuperior) {
    advice = 'Capped below listings with stronger unfiltered mods.'
  } else if (isUndercutStale) {
    advice = 'Slow market with wide undercut spread; price near Quick for faster sale.'
  } else if (synergy.isOffMeta) {
    advice = 'Mixed stat archetypes: check niche demand before pricing high.'
  } else if (priceFixedCount > 0) {
    advice = `Filtered ${priceFixedCount} stale lowball/price-fix offer(s).`
  } else if (liquidity === 'Low') {
    advice = 'Wide mod/price spread: price near Quick for faster sale.'
  }

  const rollTierDisplay = synergy.label ? `${rollInfo.label} · ${synergy.label}` : rollInfo.label

  return {
    currency: group[0],
    count: pool.length,
    excluded: group[1].length - pool.length,
    quick,
    recommended,
    ambitious,
    confidence,
    liquidity,
    rollTier: rollTierDisplay,
    cappedBySuperior,
    advice,
  }
}
