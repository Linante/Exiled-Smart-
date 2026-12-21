/** SmartPrice v0.1: pure, local calculation over listings already received by EE2.
 * No network requests, keyboard events, account data or game interaction.
 */
export type Listing = { amount: number; currency: string; account?: string; indexed?: string }
export type Estimate = {
  currency: string; count: number; excluded: number; 
  quick: number; recommended: number; ambitious: number;
  confidence: 'low' | 'medium'; disclaimer: string
}

function percentile(data: number[], fraction: number): number {
  const index = (data.length - 1) * fraction
  const left = Math.floor(index)
  return data[left] + (data[Math.min(left + 1, data.length - 1)] - data[left]) * (index - left)
}

function roundPrice(value: number): number {
  return Math.round(value * 100) / 100
}

export function estimateSmartPrice(listings: readonly Listing[]): Estimate | null {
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

  const values = [...unique.values()].map(x => x.amount).sort((a, b) => a - b)
  if (values.length < 5) return null

  const q1 = percentile(values, 0.25)
  const q3 = percentile(values, 0.75)
  const iqr = q3 - q1
  const cleaned = iqr > 0
    ? values.filter(v => v >= Math.max(0, q1 - 1.5 * iqr) && v <= q3 + 1.5 * iqr)
    : values
  if (cleaned.length < 5) return null

  const p25 = percentile(cleaned, 0.25)
  const p50 = percentile(cleaned, 0.5)
  const p75 = percentile(cleaned, 0.75)

  return {
    currency: group[0],
    count: cleaned.length,
    excluded: group[1].length - cleaned.length,
    quick: roundPrice(p25),
    recommended: roundPrice(p50),
    ambitious: roundPrice(p75),
    confidence: cleaned.length >= 15 ? 'medium' : 'low',
    disclaimer: 'Asking prices only; no confirmed sales.'
  }
}
