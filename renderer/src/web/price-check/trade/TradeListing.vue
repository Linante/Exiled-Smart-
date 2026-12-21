<template>
  <div v-if="!error" class="layout-column min-h-0" style="height: auto">
    <div class="mb-2 flex pl-2">
      <div class="mr-2 flex items-baseline text-gray-500">
        <span class="mr-1">{{ t(":matched") }}</span>
        <span v-if="!list" class="text-gray-600">...</span>
        <span v-else>{{ list.total }}{{ list.inexact ? "+" : "" }}</span>
      </div>
      <online-filter v-if="list" :filters="filters" api="trade" />
      <div class="flex-1"></div>
      <trade-links v-if="list" :get-link="makeTradeLink" />
    </div>

    <div class="layout-column overflow-y-auto overflow-x-hidden">
      <table class="table-stripped w-full">
        <thead>
          <tr class="text-left">
            <th class="trade-table-heading">
              <div class="px-2">{{ t(":price") }}</div>
            </th>
            <th v-if="item.stackSize" class="trade-table-heading">
              <div class="px-2">{{ t(":stock") }}</div>
            </th>
            <th v-if="filters.itemLevel" class="trade-table-heading">
              <div class="px-2">{{ t(":item_level") }}</div>
            </th>
            <th
              v-if="isGem || item.category === ItemCategory.UncutGem"
              class="trade-table-heading"
            >
              <div class="px-2">{{ t(":gem_level") }}</div>
            </th>
            <th v-if="isGem || grantsSkill" class="trade-table-heading">
              <div class="px-2">{{ t(":gem_sockets") }}</div>
            </th>
            <th
              v-if="(filters.quality && !filters.quality.disabled) || isGem"
              class="trade-table-heading"
            >
              <div class="px-2">{{ t(":quality") }}</div>
            </th>
            <th class="trade-table-heading" :class="{ 'w-full': !showSeller }">
              <div class="pl-4 pr-2">
                <span class="ml-1" style="padding-left: 0.375rem">{{
                  t(":listed")
                }}</span>
              </div>
            </th>
            <th v-if="showSeller" class="trade-table-heading w-full">
              <div class="px-2">{{ t(":seller") }}</div>
            </th>
          </tr>
        </thead>
        <tbody style="overflow: scroll">
          <template v-for="(result, idx) in groupedResults">
            <tr v-if="!result" :key="idx">
              <td colspan="100" class="text-transparent">***</td>
            </tr>
            <trade-item
              v-else
              :key="result.id"
              :result="result"
              :item="item"
              :show-seller="showSeller"
              :item-level="filters.itemLevel"
              :quality="filters.quality"
            />
          </template>
        </tbody>
      </table>

      <!-- Smart Value v1.6 -->
      <section
        v-if="list && smartPrice"
        class="mt-2 rounded border p-2 text-sm"
        :class="
          smartPrice.cappedBySuperior
            ? 'border-amber-600 bg-gray-900'
            : 'border-green-700 bg-gray-900'
        "
      >
        <div class="flex items-center justify-between gap-2">
          <span
            class="cursor-help font-semibold text-green-300 underline decoration-dotted"
            :title="smartPrice.confidenceTip"
          >
            Smart Value ({{ smartPrice.confidence.toUpperCase() }})
          </span>
          <span class="text-xs text-gray-300">
            <span
              class="cursor-help underline decoration-dotted"
              :title="smartPrice.liquidityTip"
            >
              Liquidity: <strong>{{ smartPrice.liquidity }}</strong>
            </span>
            ·
            <span
              class="cursor-help underline decoration-dotted"
              title="Roll Quality: compares your item's numeric stat values against min-max roll ranges. Higher rolls increase the suggested price."
            >
              {{ smartPrice.rollTier }}
            </span>
          </span>
        </div>

        <!-- Synergy & Feature Badges with Hover Tooltips -->
        <div v-if="smartPrice.badges.length" class="mt-1.5 flex flex-wrap gap-1">
          <span
            v-for="(badge, idx) in smartPrice.badges"
            :key="idx"
            :title="badge.tooltip"
            class="cursor-help rounded px-1.5 py-0.5 text-xs font-medium"
            :class="
              badge.tone === 'synergy'
                ? 'border border-blue-600 bg-blue-950 text-blue-200'
                : badge.tone === 'good'
                  ? 'border border-emerald-600 bg-emerald-950 text-emerald-200'
                  : 'border border-amber-600 bg-amber-950 text-amber-200'
            "
          >
            {{ badge.text }}
          </span>
        </div>

        <div class="mt-1.5 grid grid-cols-3 gap-1 text-center">
          <div
            class="cursor-help rounded bg-gray-800 p-1"
            title="Quick Sale (25th percentile): competitive undercut price to sell fast and free up stash space."
          >
            <div class="text-xs text-gray-400 underline decoration-dotted">Quick</div>
            <div class="font-semibold text-gray-200">
              {{ smartPrice.quick }} {{ smartPrice.currency }}
            </div>
          </div>
          <div
            class="cursor-help rounded border border-green-600 bg-gray-800 p-1"
            title="Suggested Price (weighted median): balanced fair market value adjusted for listing freshness, mod synergy, and roll quality."
          >
            <div class="text-xs text-green-300 underline decoration-dotted">Suggested</div>
            <div class="font-bold text-white">
              {{ smartPrice.recommended }} {{ smartPrice.currency }}
            </div>
          </div>
          <div
            class="cursor-help rounded bg-gray-800 p-1"
            title="Ambitious / Try (75th percentile): upper market tier if you are in no rush to sell or have desirable synergy."
          >
            <div class="text-xs text-gray-400 underline decoration-dotted">Try</div>
            <div class="font-semibold text-gray-200">
              {{ smartPrice.ambitious }} {{ smartPrice.currency }}
            </div>
          </div>
        </div>
        <div class="mt-1 text-xs text-amber-300">
          {{ smartPrice.advice }}
        </div>
        <div class="text-xs text-gray-400">
          Sample: {{ smartPrice.count }} valid ({{ smartPrice.excluded }} filtered) · Asking prices
        </div>
      </section>
      <div
        v-else-if="list && groupedResults.some(Boolean)"
        class="mt-2 text-xs text-gray-400"
      >
        Smart Value unavailable: fewer than 5 comparable sellers in one currency.
      </div>

      <!-- LIKELY PRICE FIXED -->
      <div
        v-if="isLikelyPriceFixed"
        class="mt-2 rounded border-2 border-gray-600 p-2"
      >
        <div class="flex leading-none text-gray-400">
          <div class="mt-1">
            {{ t(":likely_price_fixed") }}
          </div>
          <div class="flex-1" />
          <div class="pl-2">
            <button class="btn" @click="execFilterExaltDivine">
              {{ t(":filter_exalt_divine") }}
              <i class="fas fa-history text-xs" />
            </button>
          </div>
        </div>
      </div>

      <!-- Extraction Value -->
      <extraction-value :item="item" :first-result="groupedResults.at(0)" />
    </div>
  </div>
  <ui-error-box v-else>
    <template #name>{{ t(":error") }}</template>
    <p>Error: {{ error }}</p>
    <div v-if="error && errorFix" class="rounded border p-1">
      {{ errorFix }}
    </div>
    <template #actions>
      <button class="btn" @click="execSearch">{{ t("Retry") }}</button>
      <button class="btn" @click="openTradeLink">{{ t("Browser") }}</button>
    </template>
  </ui-error-box>
</template>

<script lang="ts">
import {
  defineComponent,
  computed,
  watch,
  PropType,
  inject,
  ref,
  onMounted,
  onUnmounted,
} from "vue";
import { useI18nNs } from "@/web/i18n";
import UiPopover from "@/web/ui/Popover.vue";
import UiErrorBox from "@/web/ui/UiErrorBox.vue";
import { createTradeRequest } from "./pathofexile-trade";
import { getTradeEndpoint } from "./common";
import { AppConfig } from "@/web/Config";
import { PriceCheckWidget } from "@/web/overlay/interfaces";
import { ItemFilters, StatFilter } from "../filters/interfaces";
import { ItemCategory, ParsedItem } from "@/parser";
import { artificialSlowdown } from "./artificial-slowdown";
import ItemQuickPrice from "@/web/ui/ItemQuickPrice.vue";
import OnlineFilter from "./OnlineFilter.vue";
import TradeLinks from "./TradeLinks.vue";
import TradeItem from "./TradeItem.vue";
import { useTradeApi } from "./trade-api";
import { estimateSmartPrice } from "./smart-price";
import { GEM, GRANTS_REAL_SKILL } from "@/parser/meta";
import ItemSumPrice from "@/web/ui/ItemSumPrice.vue";
import ExtractionValue from "./ExtractionValue.vue";

const slowdown = artificialSlowdown(900);

const SHOW_RESULTS = 20;

export default defineComponent({
  components: {
    ExtractionValue,
    ItemQuickPrice,
    ItemSumPrice,
    OnlineFilter,
    TradeLinks,
    TradeItem,
    UiErrorBox,
    UiPopover,
  },
  props: {
    filters: {
      type: Object as PropType<ItemFilters>,
      required: true,
    },
    stats: {
      type: Array as PropType<StatFilter[]>,
      required: true,
    },
    item: {
      type: Object as PropType<ParsedItem>,
      required: true,
    },
  },
  setup(props) {
    const widget = computed(() => AppConfig<PriceCheckWidget>("price-check")!);
    watch(
      () => props.item,
      (item) => {
        slowdown.reset(item);
      },
      { immediate: true },
    );

    const { error, searchResult, groupedResults, search } = useTradeApi();

    const showBrowser = inject<(url: string) => void>("builtin-browser")!;

    const { t } = useI18nNs("trade_result");

    function makeTradeLink() {
      return searchResult.value
        ? `https://${getTradeEndpoint()}/trade2/search/poe2/${props.filters.trade.league}/${searchResult.value.id}`
        : `https://${getTradeEndpoint()}/trade2/search/poe2/${props.filters.trade.league}?q=${JSON.stringify(createTradeRequest(props.filters, props.stats, props.item))}`;
    }

    const isShiftPressed = ref(false);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Shift") {
        isShiftPressed.value = true;
      }
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.key === "Shift") {
        isShiftPressed.value = false;
      }
    };

    onMounted(() => {
      window.addEventListener("keydown", handleKeyDown);
      window.addEventListener("keyup", handleKeyUp);
    });

    onUnmounted(() => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    });

    return {
      t,
      list: searchResult,
      smartPrice: computed(() => {
        if (!searchResult.value || error.value) return null;
        const isJewel = props.item.category === ItemCategory.Jewel;
        const myMods = props.stats
          .filter((s) => !(props.item.isCorrupted && s.tag === "implicit"))
          .map((s) => {
            if (typeof s.roll?.value === "number" && s.text.includes("#")) {
              return s.text.replace("#", String(s.roll.value));
            }
            return s.text;
          })
          .filter(Boolean);

        return estimateSmartPrice(
          groupedResults.value
            .filter(
              (r): r is NonNullable<typeof r> =>
                Boolean(r) && !r.isMine && !r.gone,
            )
            .map((r) => {
              const raw = r as unknown as {
                listedAt?: string;
                explicitMods?: string[];
                implicitMods?: string[];
                enchantMods?: string[];
                desecratedMods?: string[];
                item?: {
                  explicitMods?: string[];
                  implicitMods?: string[];
                  enchantMods?: string[];
                  desecratedMods?: string[];
                };
              };
              return {
                amount: r.priceAmount,
                currency: r.priceCurrency,
                account: r.accountName,
                indexed: raw.listedAt,
                mods: [
                  ...(raw.implicitMods ?? raw.item?.implicitMods ?? []),
                  ...(raw.explicitMods ?? raw.item?.explicitMods ?? []),
                  ...(raw.enchantMods ?? raw.item?.enchantMods ?? []),
                  ...(raw.desecratedMods ?? raw.item?.desecratedMods ?? []),
                ],
              };
            }),
          props.stats.map((s) => ({
            value: s.roll?.value,
            min: s.roll?.min,
            max: s.roll?.max,
            disabled: s.disabled,
          })),
          myMods,
          isJewel,
        );
      }),
      groupedResults: computed(() => {
        if (!slowdown.isReady.value) {
          return Array<undefined>(SHOW_RESULTS);
        } else {
          return [
            ...groupedResults.value,
            ...(groupedResults.value.length < SHOW_RESULTS
              ? Array<undefined>(SHOW_RESULTS - groupedResults.value.length)
              : []),
          ];
        }
      }),
      execSearch: () => {
        search(props.filters, props.stats, props.item);
      },
      execFilterExaltDivine: () => {
        props.filters.trade.currency = "exalted_divine";
      },
      error,
      errorFix: computed(() => {
        console.log(error.value);
        if (error.value?.startsWith("Query is too complex.")) {
          return t(":fix_complex_query");
        }

        return undefined;
      }),
      showSeller: computed(() => widget.value.showSeller),
      makeTradeLink,
      openTradeLink() {
        showBrowser(makeTradeLink());
      },
      isShiftPressed,
      ItemCategory,
      isGem: computed(
        () => props.item.category && GEM.has(props.item.category),
      ),
      grantsSkill: computed(
        () => props.item.category && GRANTS_REAL_SKILL.has(props.item.category),
      ),
      isLikelyPriceFixed: computed(() => {
        if (groupedResults.value.length <= 15) {
          return false;
        }
        const commonCurrencyPrices = groupedResults.value.filter((res) => {
          return (
            /chaos|exalted|divine/i.test(res.priceCurrency) ||
            ((res.priceCurrency === "aug" ||
              res.priceCurrency === "regal" ||
              res.priceCurrency === "transmute") &&
              res.priceAmount < 30)
          );
        });
        if (commonCurrencyPrices.length < 5) {
          return true;
        }

        return false;
      }),
      addedAugments: computed(() => {
        return props.item.augmentSockets?.augments.filter(
          (i) => i && !i.existing,
        );
      }),
    };
  },
});
</script>

<style lang="postcss">
.trade-table-heading {
  @apply sticky top-0;
  @apply bg-gray-800;
  @apply m-0 p-0;
  @apply whitespace-nowrap;

  & > div {
    @apply border-b border-gray-700;
  }
}

.account-status {
  width: 0.375rem;
  height: 0.375rem;
  border-radius: 100%;

  &.instantBuyout {
    /* */
  }

  &.online {
    @apply bg-pink-400;
  }

  &.offline {
    @apply bg-red-600;
  }

  &.afk {
    @apply bg-orange-500;
  }

  &.rank-2 {
    @apply bg-blue-600;
  }

  &.rank-3 {
    @apply bg-yellow-600;
  }
}
</style>
