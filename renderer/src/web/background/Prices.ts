import { shallowRef, watch, readonly, computed } from "vue";
import { createGlobalState } from "@vueuse/core";
import { Host } from "@/web/background/IPC";
import { useLeagues } from "./Leagues";
import { AppConfig } from "../Config";
import { PriceCheckWidget } from "../overlay/widgets";
import {
  AUGMENT_DATA_BY_AUGMENT,
  BaseType,
  DropEntry,
  ITEM_BY_REF,
  ITEM_BY_TRANSLATED,
} from "@/assets/data";

export type NinjaSchema = NinjaSchemaV1;
type NinjaSchemaV1 = {
  schemaVersion: 1;
  map: Array<{
    ns: "ITEM" | "GEM" | "UNIQUE";
    cx: boolean;
    url: string;
    type: string;
  }>;
};

interface NinjaDenseExchangeInfo {
  name: string;
  variant?: string;
  primaryValue: number;
  detailsId: string;
  id: string;
  volumePrimaryValue: number;
  maxVolumeCurrency: string;
  maxVolumeRate: number;
  sparkline: {
    totalChange: number;
    data: Array<number | null>;
  };
}

interface NinjaDenseStashInfo {
  name: string;
  variant?: string;
  primaryValue: number;
  detailsId: string;
  sparkline: {
    totalChange: number;
    data: Array<number | null>;
  };
}

interface NinjaXchgRates {
  rates: Record<string, number>;
  primary: string;
  secondary: string;
}

type PriceDatabase = Array<{
  ns: string;
  cx: boolean;
  url: string;
  lines: string;
}>;
const RETRY_INTERVAL_MS = 4 * 60 * 1000;
const UPDATE_INTERVAL_MS = 31 * 60 * 1000;
const INTEREST_SPAN_MS = 20 * 60 * 1000;

interface DbQuery {
  ns: string;
  name: string;
  variant?: string;
}

export interface CurrencyValue {
  min: number;
  max: number;
  currency: "chaos" | "exalted" | "div";
}

export interface CoreCurrency {
  id: "exalted" | "chaos" | "div";
  abbrev: string;
  ref: string;
  text: string;
  icon: string;
}

export interface BossDropEntry {
  name: string;
  kind: "Unique" | "Lineage Gem" | "Currency / Key";
}

export interface PinnacleBossInfo {
  id: string;
  name: string;
  activity: string;
  entry: string;
  drops: BossDropEntry[];
}

export const PINNACLE_BOSSES: PinnacleBossInfo[] = [
  {
    id: "arbiter",
    name: "The Arbiter of Ash",
    activity: "The Burning Monolith",
    entry: "3x Crisis Fragments (Ancient, Faded, Weathered)",
    drops: [
      { name: "Morior Invictus", kind: "Unique" },
      { name: "Ab Aeterno", kind: "Unique" },
      { name: "Solus Ipse", kind: "Unique" },
      { name: "Sine Aequo", kind: "Unique" },
      { name: "The Hammer of Faith", kind: "Unique" },
      { name: "Sacred Flame", kind: "Unique" },
      { name: "Calamity Fragment", kind: "Currency / Key" },
    ],
  },
  {
    id: "divine-arbiter",
    name: "Divine Arbiter (Uber)",
    activity: "The Burning Monolith (Uber)",
    entry: "3x Calamity Fragments",
    drops: [
      { name: "Sacred Flame", kind: "Unique" },
      { name: "The Hammer of Faith", kind: "Unique" },
      { name: "Morior Invictus", kind: "Unique" },
      { name: "Ab Aeterno", kind: "Unique" },
      { name: "Solus Ipse", kind: "Unique" },
      { name: "Sine Aequo", kind: "Unique" },
    ],
  },
  {
    id: "xesht",
    name: "Xesht, We That Are One",
    activity: "Twisted Domain (Breach)",
    entry: "Breachstone",
    drops: [
      { name: "Hand of Wisdom and Action", kind: "Unique" },
      { name: "Controlled Metamorphosis", kind: "Unique" },
      { name: "Skin of the Loyal", kind: "Unique" },
      { name: "Beyond Reach", kind: "Unique" },
      { name: "Choir of the Storm", kind: "Unique" },
      { name: "Xoph's Blood", kind: "Unique" },
      { name: "The Pandemonius", kind: "Unique" },
      { name: "Uul-Netol's Embrace", kind: "Unique" },
    ],
  },
  {
    id: "king-in-the-mists",
    name: "The King in the Mists",
    activity: "Crux of Nothingness (Ritual)",
    entry: "An Audience with the King",
    drops: [
      { name: "Ingenuity", kind: "Unique" },
      { name: "From Nothing", kind: "Unique" },
      { name: "Beetlebite", kind: "Unique" },
      { name: "Pragmatism", kind: "Unique" },
      { name: "The Burden of Shadows", kind: "Unique" },
    ],
  },
  {
    id: "bodach",
    name: "The Bodach",
    activity: "Ritual Pinnacle Boss",
    entry: "5x Call of the Shadows",
    drops: [
      { name: "Vestige of Darkness", kind: "Unique" },
      { name: "Liminal Coil", kind: "Unique" },
      { name: "Forgotten Warden", kind: "Unique" },
      { name: "Periphery", kind: "Unique" },
      { name: "Sylvan's Effigy", kind: "Unique" },
      { name: "Catha's Brilliance", kind: "Lineage Gem" },
      { name: "Mórrígan's Insight", kind: "Lineage Gem" },
      { name: "Carved Mischief", kind: "Currency / Key" },
      { name: "Carved Majesty", kind: "Currency / Key" },
      { name: "Carved Tenacity", kind: "Currency / Key" },
      { name: "Carved Cunning", kind: "Currency / Key" },
    ],
  },
  {
    id: "olroth",
    name: "Olroth, Origin of the Fall",
    activity: "Expedition Logbook (Lvl 79+)",
    entry: "Logbook (Knights of the Sun / Boss)",
    drops: [
      { name: "Olroth's Resolve", kind: "Unique" },
      { name: "Heroic Tragedy", kind: "Unique" },
      { name: "Keeper of the Arc", kind: "Unique" },
      { name: "Svalinn", kind: "Unique" },
    ],
  },
  {
    id: "medved-vorana-uhtred",
    name: "Medved / Vorana / Uhtred",
    activity: "Expedition Logbook Bosses",
    entry: "Expedition Logbook (Order / Black Scythe / Druids)",
    drops: [
      { name: "Heroic Tragedy", kind: "Unique" },
      { name: "Faithguard", kind: "Unique" },
      { name: "Alkem Eira", kind: "Unique" },
      { name: "Cadigan's Crown", kind: "Unique" },
      { name: "Olroth's Resolve", kind: "Unique" },
    ],
  },
  {
    id: "abberath",
    name: "Abberath (Triskelion)",
    activity: "Expedition / Triskelion Encounter",
    entry: "Triskelion / Expedition Remnant",
    drops: [
      { name: "Abberath's Hooves", kind: "Unique" },
      { name: "Heroic Tragedy", kind: "Unique" },
    ],
  },
  {
    id: "simulacrum",
    name: "Simulacrum (Kosis & Omniphobia)",
    activity: "Delirium Waves (15 Waves)",
    entry: "Simulacrum (300 Splinters)",
    drops: [
      { name: "Megalomaniac", kind: "Unique" },
      { name: "Melting Maelstrom", kind: "Unique" },
      { name: "Assailum", kind: "Unique" },
      { name: "Perfidy", kind: "Unique" },
      { name: "Collapsing Horizon", kind: "Unique" },
      { name: "Strugglescream", kind: "Unique" },
    ],
  },
  {
    id: "raven",
    name: "Raven (Delirium Boss)",
    activity: "Delirium Pinnacle Encounter",
    entry: "Delirium Boss Key / Simulacrum",
    drops: [
      { name: "Megalomaniac", kind: "Unique" },
      { name: "Melting Maelstrom", kind: "Unique" },
      { name: "Strugglescream", kind: "Unique" },
    ],
  },
  {
    id: "zarokh",
    name: "Zarokh, the Temporal",
    activity: "Trial of the Sekhemas (4th Floor)",
    entry: "Test of Time Barya (Lvl 75+)",
    drops: [
      { name: "Temporalis", kind: "Unique" },
      { name: "Against the Darkness", kind: "Unique" },
      { name: "Sandstorm Visage", kind: "Unique" },
      { name: "Sekhema's Resolve", kind: "Unique" },
      { name: "Blessed Bonds", kind: "Unique" },
      { name: "The Last Flame", kind: "Currency / Key" },
    ],
  },
  {
    id: "trialmaster",
    name: "The Trialmaster",
    activity: "Trial of Chaos (10 Waves)",
    entry: "Inscribed Ultimatum + 3 Fates",
    drops: [
      { name: "Adorned", kind: "Unique" },
      { name: "Mahuxotl's Machination", kind: "Unique" },
      { name: "Hateforge", kind: "Unique" },
      { name: "Glimpse of Chaos", kind: "Unique" },
      { name: "Zerphi's Genesis", kind: "Unique" },
    ],
  },
  {
    id: "kulemak",
    name: "Kulemak (Abyss Pinnacle)",
    activity: "Abyssal Depths / Well of Souls",
    entry: "Abyssal Invitation / Depths Key",
    drops: [
      { name: "Darkness Enthroned", kind: "Unique" },
      { name: "Lightpoacher", kind: "Unique" },
      { name: "Shroud of the Lightless", kind: "Unique" },
      { name: "Bubonic Trail", kind: "Unique" },
      { name: "Tombfist", kind: "Unique" },
      { name: "Amanamu's Gaze", kind: "Unique" },
      { name: "Tecrod's Gaze", kind: "Unique" },
    ],
  },
  {
    id: "black-knight",
    name: "The Black Knight",
    activity: "Starfall Crater (Atlas Encounter)",
    entry: "Random Atlas Map Event (Starfall Crater)",
    drops: [
      { name: "Svalinn", kind: "Unique" },
      { name: "The Surrender", kind: "Unique" },
    ],
  },
  {
    id: "sevira",
    name: "Sevira, Sovereign of Silas",
    activity: "Pinnacle / Sovereign Encounter",
    entry: "Sovereign Invitation / Map Boss",
    drops: [
      { name: "Bloodvial of Sevira", kind: "Unique" },
      { name: "Headhunter", kind: "Unique" },
    ],
  },
  {
    id: "atziri",
    name: "Atziri, Queen of the Vaal",
    activity: "The Apex of Sacrifice / Vaal Pinnacle",
    entry: "Vaal Sacrifice Fragments",
    drops: [
      { name: "Atziri's Acuity", kind: "Unique" },
      { name: "Atziri's Disfavour", kind: "Unique" },
      { name: "Atziri's Splendour", kind: "Unique" },
      { name: "Atziri's Step", kind: "Unique" },
      { name: "Atziri's Promise", kind: "Unique" },
      { name: "The Vertex", kind: "Unique" },
    ],
  },
];

function getAvailableCoreCurrencies(): CoreCurrency[] {
  return [
    {
      id: "exalted",
      abbrev: "ex",
      ref: "Exalted Orb",
      text: "Exalted Orb",
      icon: "/images/exa.png",
    },
    {
      id: "chaos",
      abbrev: "c",
      ref: "Chaos Orb",
      text: "Chaos Orb",
      icon: "/images/chaos.png",
    },
  ];
}
export const DivCurrency: CoreCurrency = {
  id: "div",
  abbrev: "div",
  ref: "Divine Orb",
  text: "Divine Orb",
  icon: "/images/div.png",
};
function describeBaseType(bt: BaseType): string[] {
  const lines: string[] = [];

  if (bt.craftable?.category) {
    lines.push(`Category: ${bt.craftable.category}`);
  } else if (bt.namespace === "UNIQUE" && bt.unique?.base) {
    lines.push(`Unique ${bt.unique.base}`);
  } else if (bt.namespace === "GEM") {
    lines.push("Skill / Support Gem");
  }

  if (bt.disc?.sectionText) {
    lines.push(bt.disc.sectionText);
  }

  if (bt.augment && bt.augment.length > 0) {
    for (const aug of bt.augment) {
      const cats = aug.categories?.length
        ? `[${aug.categories.join(", ")}] `
        : "";
      let statLine = aug.string;
      if (aug.values && aug.values.length > 0) {
        let idx = 0;
        statLine = statLine.replace(/#/g, () =>
          String(aug.values[idx++] ?? "#"),
        );
      }
      lines.push(`${cats}${statLine}`);
    }
  }

  if (bt.unique?.fixedStats && bt.unique.fixedStats.length > 0) {
    lines.push(...bt.unique.fixedStats);
  }

  if (lines.length === 0 && bt.tags && bt.tags.length > 0) {
    const cleanTags = bt.tags
      .filter((t) => t !== "default")
      .map((t) => t.replace(/_/g, " "));
    if (cleanTags.length > 0) {
      lines.push(`Type: ${cleanTags.join(", ")}`);
    }
  }

  return lines;
}

function lookupItemDescription(rawName: string, nsHint: string): string[] {
  const augList = AUGMENT_DATA_BY_AUGMENT?.[rawName];
  if (augList && augList.length > 0) {
    const augLines: string[] = [];
    for (const aug of augList) {
      const cats = aug.categories?.length
        ? `[${aug.categories.join(", ")}] `
        : "";
      let statLine = aug.baseStat;
      if (aug.values && aug.values.length > 0) {
        let idx = 0;
        statLine = statLine.replace(/#/g, () =>
          String(aug.values[idx++] ?? "#"),
        );
      }
      augLines.push(`${cats}${statLine}`);
    }
    if (augLines.length > 0) return augLines;
  }

  const namespaces: Array<BaseType["namespace"]> =
    nsHint === "UNIQUE"
      ? ["UNIQUE", "ITEM"]
      : nsHint === "GEM"
        ? ["GEM", "ITEM"]
        : ["ITEM", "UNIQUE", "GEM"];

  for (const ns of namespaces) {
    const found =
      ITEM_BY_REF(ns, rawName) ?? ITEM_BY_TRANSLATED(ns, rawName);
    if (found && found.length > 0) {
      const details = describeBaseType(found[0]);
      if (details.length > 0) return details;
    }
  }
  return [];
}

const REMOTE_DESC_CACHE = new Map<string, string[]>();
const REMOTE_DESC_INFLIGHT = new Map<string, Promise<string[]>>();

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&ndash;|&mdash;/gi, "-");
}

function parsePoe2DbCard(html: string): string[] {
  const lines: string[] = [];
  const blockRx =
    /<div[^>]*class="[^"]*(?:explicitMod|implicitMod|enchantMod|secDescrText|descrText|property)[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;

  let m: RegExpExecArray | null;
  while ((m = blockRx.exec(html)) !== null) {
    const inner = m[1]
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " ");
    const cleaned = decodeHtmlEntities(inner)
      .split(/\r?\n/)
      .map((s) => s.replace(/\s+/g, " ").trim())
      .filter((s) => s.length >= 3 && s.length <= 180);

    for (const line of cleaned) {
      if (
        !/^(Requires|Item Level|Level:|Quality:|Stack Size:|Place into)/i.test(
          line,
        ) &&
        !lines.includes(line)
      ) {
        lines.push(line);
      }
      if (lines.length >= 10) break;
    }
    if (lines.length >= 10) break;
  }

  return lines;
}

export async function fetchItemFullDescription(
  rawName: string,
  baseLines: string[],
): Promise<string[]> {
  if (REMOTE_DESC_CACHE.has(rawName)) {
    return REMOTE_DESC_CACHE.get(rawName)!;
  }
  if (REMOTE_DESC_INFLIGHT.has(rawName)) {
    return REMOTE_DESC_INFLIGHT.get(rawName)!;
  }

  const job = (async () => {
    try {
      const slug = encodeURIComponent(
        rawName.trim().replace(/\s+/g, "_").replace(/['’]/g, ""),
      );
      const resp = await Host.proxy(`poe2db.tw/us/${slug}`);
      const html = await resp.text();
      const parsed = parsePoe2DbCard(html);
      const merged = [...baseLines];
      for (const line of parsed) {
        if (!merged.includes(line)) {
          merged.push(line);
        }
      }
      const finalLines = merged.slice(0, 12);
      REMOTE_DESC_CACHE.set(rawName, finalLines);
      return finalLines;
    } catch {
      REMOTE_DESC_CACHE.set(rawName, baseLines);
      return baseLines;
    } finally {
      REMOTE_DESC_INFLIGHT.delete(rawName);
    }
  })();

  REMOTE_DESC_INFLIGHT.set(rawName, job);
  return job;
}
export const usePoeninja = createGlobalState(() => {
  const leagues = useLeagues();

  const ITEM_DROP = shallowRef<DropEntry[]>([]);

  const availableCoreCurrencies = shallowRef<CoreCurrency[]>([]);
  const selectedCoreCurrencyId = computed<"exalted" | "chaos">({
    get() {
      return availableCoreCurrencies.value.length
        ? AppConfig<PriceCheckWidget>("price-check")!.coreCurrency
        : "exalted";
    },
    set(id) {
      AppConfig<PriceCheckWidget>("price-check")!.coreCurrency = id;
    },
  });

  const selectedCoreCurrency = computed(() => {
    const { coreCurrency } = AppConfig<PriceCheckWidget>("price-check")!;
    if (!availableCoreCurrencies.value || !coreCurrency) return undefined;
    const listed = availableCoreCurrencies.value.find(
      (currency) => currency.id === coreCurrency,
    );
    return listed;
  });

  const xchgRate = shallowRef<number | undefined>(undefined);
  const xchgRateCurrency = shallowRef<"chaos" | "exalted" | undefined>(
    undefined,
  );

  const isLoading = shallowRef(false);
  let PRICES_DB: PriceDatabase = [];
  let lastUpdateTime = 0;
  let downloadController: AbortController | undefined;
  let lastInterestTime = 0;

  let priceCache = new Map<string, CurrencyValue>();

  async function load(force: boolean = false) {
    const league = leagues.selected.value;
    if (!league || !league.isPopular || league.realm !== "pc-ggg") return;
    if (
      !force &&
      (Date.now() - lastUpdateTime < UPDATE_INTERVAL_MS ||
        Date.now() - lastInterestTime > INTEREST_SPAN_MS)
    )
      return;
    if (downloadController) downloadController.abort();
    try {
      isLoading.value = true;
      downloadController = new AbortController();

      ITEM_DROP.value = JSON.parse(
        await Host.proxy("api.exiledexchange2.dev/proxy/data/item-drop.json", {
          signal: downloadController.signal,
        }).then((r) => r.text()),
      );

      availableCoreCurrencies.value = getAvailableCoreCurrencies().map(
        (currency) => ({
          ...currency,
          text: ITEM_BY_REF("ITEM", currency.ref)![0].name,
        }),
      );
      const haveCurrency = availableCoreCurrencies.value.some(
        (currency) => currency.id === selectedCoreCurrencyId.value,
      );
      if (!haveCurrency) {
        selectedCoreCurrencyId.value = "exalted";
      }

      const ninjaSchema: NinjaSchema = JSON.parse(
        await Host.proxy(
          "api.exiledexchange2.dev/proxy/data/namespaceMap.json",
          {
            signal: downloadController.signal,
          },
        ).then((r) => r.text()),
      );
      const response = await Host.proxy(
        `api.exiledexchange2.dev/proxy/${selectedLeagueToUrl(true)}/overviewData.json`,
        {
          signal: downloadController.signal,
        },
      );
      const jsonBlob = await response.text();

      const ninjaXchg = parseXchg(jsonBlob);

      PRICES_DB = splitJsonBlob(jsonBlob, ninjaSchema);

      const divineRates = ninjaXchg.rates;
      const preferred = selectedCoreCurrency.value;

      if (divineRates && Object.values(divineRates).some((v) => v >= 10)) {
        if (
          preferred &&
          preferred.id !== "div" &&
          divineRates[preferred.id] >= 5
        ) {
          xchgRate.value = divineRates[preferred.id];
          xchgRateCurrency.value = preferred.id;
        } else {
          xchgRate.value = divineRates.exalted;
          xchgRateCurrency.value = "exalted";
        }
      }

      priceCache = new Map<string, CurrencyValue>();

      lastUpdateTime = Date.now();
    } catch (e) {
      console.warn(e);
    } finally {
      isLoading.value = false;
    }
  }

  function queuePricesFetch() {
    lastInterestTime = Date.now();
    load();
  }

  function selectedLeagueToUrl(proxy: boolean): string {
    const league = leagues.selectedId.value!;
    switch (league) {
      case "Standard":
        return "standard";
      case "Hardcore":
        return "hardcore";
    }
    if (proxy) {
      return league;
    }

    const ninjaLeague = league.toLowerCase().replaceAll(" ", "");
    if (ninjaLeague.startsWith("hc")) {
      return ninjaLeague.slice(2) + "hc";
    }
    return ninjaLeague;
  }

  function findPriceByQuery(query: DbQuery) {
    const searchString = JSON.stringify({
      name: query.name,
      variant: query.variant,
      primaryValue: 0,
    }).replace(":0}", ":");
    const endSearchString = "}}";

    for (const { ns, cx, url, lines } of PRICES_DB) {
      if (ns !== query.ns) continue;

      const startPos = lines.indexOf(searchString);
      if (startPos === -1) continue;
      const endPos = lines.indexOf(endSearchString, startPos);

      const info: NinjaDenseExchangeInfo | NinjaDenseStashInfo = JSON.parse(
        lines.slice(startPos, endPos + endSearchString.length),
      );

      return {
        ...info,
        cx,
        url: `https://poe.ninja{selectedLeagueToUrl(false)}/${url}/${info.detailsId}`,
      };
    }
    return null;
  }

  function autoCurrency(
    value: number | [number, number],
    coreOnly: boolean = false,
  ): CurrencyValue {
    if (Array.isArray(value)) {
      const coreValue = value.map(divineToCore);
      if (coreValue[0] > (xchgRate.value || 9999) && !coreOnly) {
        return {
          min: value[0],
          max: value[1],
          currency: "div",
        };
      }
      if (selectedCoreCurrency.value?.id) {
        return {
          min: coreValue[0],
          max: coreValue[1],
          currency: selectedCoreCurrency.value.id,
        };
      }
      return { min: value[0], max: value[1], currency: "div" };
    }
    const coreValue = divineToCore(value);
    if (coreValue > (xchgRate.value || 9999) * 0.94 && !coreOnly) {
      if (coreValue < (xchgRate.value || 9999) * 1.06) {
        return { min: 1, max: 1, currency: "div" };
      } else {
        return {
          min: value,
          max: value,
          currency: "div",
        };
      }
    }
    if (selectedCoreCurrency.value?.id) {
      return {
        min: coreValue,
        max: coreValue,
        currency: selectedCoreCurrency.value.id,
      };
    }
    return { min: value, max: value, currency: "div" };
  }

  function divineToCore(count: number) {
    return count * (xchgRate.value || 9999);
  }

  function cachedCurrencyByQuery(query: DbQuery, count: number) {
    const key = `${query.ns}:${query.name}:${query.variant ?? ""}:${count}`;
    if (priceCache.has(key)) {
      return priceCache.get(key)!;
    }

    const price = findPriceByQuery(query);
    if (!price) {
      return;
    }
    const currency = autoCurrency(price.primaryValue * count);
    priceCache.set(key, currency);
    return currency;
  }

  function toDivine(value: CurrencyValue): CurrencyValue {
    if (value.currency === "div") return value;
    if (xchgRate.value) {
      if (xchgRateCurrency.value !== value.currency) {
        throw new Error(
          `Cannot convert ${value.currency} to div, current core currency is ${xchgRateCurrency.value}`,
        );
      }

      return {
        min: value.min / xchgRate.value,
        max: value.max / xchgRate.value,
        currency: "div",
      };
    }
    return value;
  }

  function addPrice(
    addend1: CurrencyValue,
    addend2: CurrencyValue,
  ): CurrencyValue {
    const addend1Div = toDivine(addend1);
    const addend2Div = toDivine(addend2);

    return autoCurrency([
      addend1Div.min + addend2Div.min,
      addend1Div.max + addend2Div.max,
    ]);
  }

  function subtractPrice(
    minuend: CurrencyValue,
    subtrahend: CurrencyValue,
  ): CurrencyValue {
    const minuendDiv = toDivine(minuend);
    const subtrahendDiv = toDivine(subtrahend);

    return autoCurrency([
      minuendDiv.min - subtrahendDiv.max,
      minuendDiv.max - subtrahendDiv.min,
    ]);
  }

  function comparePrice(
    left: CurrencyValue,
    op: ">" | ">=" | "==" | "===" | "<=" | "<",
    right: CurrencyValue,
  ): boolean {
    const leftDiv = toDivine(left);
    const rightDiv = toDivine(right);

    switch (op) {
      case ">":
        return leftDiv.min > rightDiv.max;
      case ">=":
        return leftDiv.min >= rightDiv.max;
      case "==":
        return leftDiv.min === rightDiv.max && leftDiv.max === rightDiv.min;
      case "===":
        return (
          left.currency === right.currency &&
          leftDiv.min === rightDiv.max &&
          leftDiv.max === rightDiv.min
        );
      case "<=":
        return leftDiv.max <= rightDiv.min;
      case "<":
        return leftDiv.max < rightDiv.min;
    }
  }
  function searchNinjaByName(query: string): Array<{
    name: string;
    rawName: string;
    ns: string;
    exaltedValue: number;
    divineValue: number;
    description: string[];
    url: string;
  }> {
    queuePricesFetch();
    const raw = query.trim();
    if (!PRICES_DB.length) {
      load(true);
      return [];
    }

    const qtyMatch = raw.match(/^(\d+)\s*[xх]?\s+(.+)$/i);
    const qty = qtyMatch ? Math.max(1, parseInt(qtyMatch[1], 10)) : 1;
    const q = (qtyMatch ? qtyMatch[2] : raw).toLowerCase().trim();
    if (q.length < 2) return [];

    const found = new Map<
      string,
      {
        name: string;
        rawName: string;
        ns: string;
        exaltedValue: number;
        divineValue: number;
        description: string[];
        url: string;
      }
    >();
    const rate = xchgRate.value || 100;
    const itemEntryRx =
      /"name":"([^"]+)"(?:,"variant":"([^"]*)")?,"primaryValue":([0-9.]+),"detailsId":"([^"]+)"/g;

    for (const { ns, url, lines } of PRICES_DB) {
      itemEntryRx.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = itemEntryRx.exec(lines)) !== null) {
        const rawName = match[1];
        const primaryValue = parseFloat(match[3]);
        const detailsId = match[4];
        if (!rawName || !Number.isFinite(primaryValue)) continue;
        if (!rawName.toLowerCase().includes(q)) continue;

        const totalDiv = primaryValue * qty;
        const divVal = Math.round(totalDiv * 100) / 100;
        const exVal = Math.round(totalDiv * rate * 10) / 10;
        const displayName = qty > 1 ? `${qty}x ${rawName}` : rawName;
        const existing = found.get(displayName);
        if (!existing || divVal > existing.divineValue) {
          const baseDesc = lookupItemDescription(rawName, ns);
          found.set(displayName, {
            name: displayName,
            rawName,
            ns,
            exaltedValue: exVal,
            divineValue: divVal,
            description: REMOTE_DESC_CACHE.get(rawName) ?? baseDesc,
            url: `https://poe.ninja{selectedLeagueToUrl(false)}/${url}/${detailsId}`,
          });
        }
      }
    }

    return [...found.values()]
      .sort((a, b) => b.divineValue - a.divineValue)
      .slice(0, 8);
  }

  function getExactNinjaItem(
    rawName: string,
    kindHint: BossDropEntry["kind"],
  ): {
    name: string;
    rawName: string;
    ns: string;
    exaltedValue: number;
    divineValue: number;
    description: string[];
    url: string;
    hasPrice: boolean;
  } {
    queuePricesFetch();
    const nsGuess =
      kindHint === "Unique"
        ? "UNIQUE"
        : kindHint === "Lineage Gem"
          ? "GEM"
          : "ITEM";
    const baseDesc = lookupItemDescription(rawName, nsGuess);
    const cachedDesc = REMOTE_DESC_CACHE.get(rawName) ?? baseDesc;

    if (!PRICES_DB.length) {
      load(true);
      return {
        name: rawName,
        rawName,
        ns: nsGuess,
        exaltedValue: 0,
        divineValue: 0,
        description: cachedDesc,
        url: "",
        hasPrice: false,
      };
    }

    const rate = xchgRate.value || 100;
    const escaped = rawName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const exactRx = new RegExp(
      `"name":"${escaped}"(?:,"variant":"([^"]*)")?,"primaryValue":([0-9.]+),"detailsId":"([^"]+)"`,
    );

    let bestDiv = -1;
    let bestNs = nsGuess;
    let bestUrl = "";

    for (const { ns, url, lines } of PRICES_DB) {
      const m = exactRx.exec(lines);
      if (!m) continue;
      const val = parseFloat(m[2]);
      if (Number.isFinite(val) && val > bestDiv) {
        bestDiv = val;
        bestNs = ns;
        bestUrl = `https://poe.ninja{selectedLeagueToUrl(false)}/${url}/${m[3]}`;
      }
    }

    if (bestDiv >= 0) {
      return {
        name: rawName,
        rawName,
        ns: bestNs,
        exaltedValue: Math.round(bestDiv * rate * 10) / 10,
        divineValue: Math.round(bestDiv * 100) / 100,
        description: cachedDesc,
        url: bestUrl,
        hasPrice: true,
      };
    }

    return {
      name: rawName,
      rawName,
      ns: nsGuess,
      exaltedValue: 0,
      divineValue: 0,
      description: cachedDesc,
      url: "",
      hasPrice: false,
    };
  }

  setInterval(() => {
    load();
  }, RETRY_INTERVAL_MS);

  watch(leagues.selectedId, () => {
    xchgRate.value = undefined;
    PRICES_DB = [];
    load(true);
  });

  watch(selectedCoreCurrencyId, (curr, prev) => {
    if (curr === prev) return;
    xchgRateCurrency.value = curr ?? "exalted";
    xchgRate.value = undefined;
    PRICES_DB = [];
    load(true);
  });

  return {
    xchgRate: readonly(xchgRate),
    xchgRateCurrency: readonly(selectedCoreCurrency),
    findPriceByQuery,
    autoCurrency,
    queuePricesFetch,
    cachedCurrencyByQuery,
    searchNinjaByName,
    getExactNinjaItem,
    initialLoading: () => isLoading.value && !PRICES_DB.length,
    availableCoreCurrencies: readonly(availableCoreCurrencies),
    ITEM_DROP,
    addPrice,
    subtractPrice,
    comparePrice,
  };
});

function parseXchg(jsonBlob: string): NinjaXchgRates {
  const RATES = '{"rates":';
  const END_RATES = '"}';
  const startPos = jsonBlob.indexOf(RATES);
  const endPos = jsonBlob.indexOf(END_RATES, startPos) + END_RATES.length;
  return JSON.parse(jsonBlob.slice(startPos, endPos));
}

function splitJsonBlob(jsonBlob: string, schema: NinjaSchema): PriceDatabase {
  const NINJA_OVERVIEW = '{"type":"';
  if (schema.schemaVersion !== 1) {
    console.warn("Unsupported ninja schema version", schema.schemaVersion);
    return [];
  }
  const NAMESPACE_MAP: Array<{
    ns: string;
    cx: boolean;
    url: string;
    type: string;
  }> = schema.map;

  const database: PriceDatabase = [];
  let startPos = jsonBlob.indexOf(NINJA_OVERVIEW);
  if (startPos === -1) return [];

  while (true) {
    const endPos = jsonBlob.indexOf(NINJA_OVERVIEW, startPos + 1);

    const type = jsonBlob.slice(
      startPos + NINJA_OVERVIEW.length,
      jsonBlob.indexOf('"', startPos + NINJA_OVERVIEW.length),
    );
    const lines = jsonBlob.slice(
      startPos,
      endPos === -1 ? jsonBlob.length : endPos,
    );

    const isSupported = NAMESPACE_MAP.find((entry) => entry.type === type);
    if (isSupported) {
      database.push({
        ns: isSupported.ns,
        cx: isSupported.cx,
        url: isSupported.url,
        lines,
      });
    }

    if (endPos === -1) break;
    startPos = endPos;
  }
  return database;
}

export function displayRounding(
  value: number,
  fraction: boolean = false,
  truncateLargeNumbers: boolean = false,
): string {
  if (fraction && Math.abs(value) < 1) {
    if (value === 0) return "0";
    const r = `1\u200A/\u200A${displayRounding(1 / value)}`;
    return r === "1\u200A/\u200A1" ? "1" : r;
  }
  if (Math.abs(value) < 10) {
    return Number(value.toFixed(1)).toString().replace(".", "\u200A.\u200A");
  }
  if (truncateLargeNumbers && Math.abs(value) > 2250) {
    if (Math.abs(value) < 1_050_000) {
      return (
        Number((value / 1000).toFixed(1))
          .toString()
          .replace(".", "\u200A.\u200A") + "k"
      );
    }
    if (Math.abs(value) < 1_050_000_000) {
      return (
        Number((value / 1_000_000).toFixed(1))
          .toString()
          .replace(".", "\u200A.\u200A") + "m"
      );
    }
    if (Math.abs(value) < 1_050_000_000_000) {
      return (
        Number((value / 1_000_000_000).toFixed(1))
          .toString()
          .replace(".", "\u200A.\u200A") + "b"
      );
    }
    return (
      Number((value / 1_000_000_000_000).toFixed(1))
        .toString()
        .replace(".", "\u200A.\u200A") + "t"
    );
  }
  return Math.round(value).toString();
}

// eslint-disable-next-line @typescript-eslint/naming-convention
export const __testExports = {
  parseXchg,
  splitJsonBlob,
};
