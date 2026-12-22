<template>
  <div
    id="overlay-window"
    class="relative h-full w-full overflow-hidden"
    :style="{ '--game-panel': poePanelWidth.toFixed(4) + 'px' }"
  >
    <div
      style="top: 0; left: 0; height: 100%; width: 100%; position: absolute"
      :style="{ background: overlayBackground }"
      @click="handleBackgroundClick"
    ></div>
    <template v-for="widget of widgets" :key="widget.wmId">
      <component
        v-show="isVisible(widget.wmId)"
        :config="widget"
        :id="`widget-${widget.wmId}`"
        :is="registry.getWidgetComponent(widget.wmType)"
      />
    </template>
    <pre
      v-if="showLogs"
      class="widget-default-style mx-auto mt-6 overflow-hidden p-4"
      style="
        max-width: 38rem;
        z-index: 999;
        position: absolute;
        left: 0;
        right: 0;
      "
      >{{ logs }}</pre
    >
    <loading-animation />

    <!-- Verisium Remnant & Quick Price Lookup (Alt + V) -->
    <div
      v-if="remnantOpen"
      class="widget-default-style mx-auto mt-6 rounded border border-emerald-600 bg-gray-900 p-3 text-sm text-gray-100 shadow-xl"
      style="
        min-width: 26rem;
        max-width: 36rem;
        z-index: 999;
        position: absolute;
        left: 0;
        right: 0;
      "
      @mousedown.stop
      @click.stop
    >
      <div
        class="flex items-center justify-between border-b border-gray-700 pb-1.5"
      >
        <span class="font-bold text-emerald-300">
          Quick Price Lookup (poe.ninja)
        </span>
        <button
          class="rounded bg-gray-800 px-2 py-0.5 text-xs text-gray-300 hover:bg-gray-700"
          @click="closeRemnantScanner"
        >
          ✕
        </button>
      </div>

      <div class="mt-2">
        <input
          ref="remnantInputRef"
          v-model="remnantQuery"
          type="text"
          placeholder="Type item, gem, unique, omen, rune (e.g. mageblood, spark, 3 regal)..."
          class="w-full rounded border border-gray-600 bg-gray-800 px-2 py-1.5 text-xs text-white placeholder-gray-400 focus:border-emerald-500 focus:outline-none"
          @keydown.esc="closeRemnantScanner"
        />
      </div>

      <div
        v-if="remnantQuery.trim().length < 2"
        class="mt-2 text-xs text-gray-400"
      >
        Start typing 2+ letters to check live poe.ninja prices (hover any item for full stats & description).
      </div>
      <div
        v-else-if="displayedRemnantItems.length === 0"
        class="mt-2 text-xs text-amber-300"
      >
        No items matching "{{ remnantQuery }}" found on poe.ninja.
      </div>
      <div v-else class="mt-2 space-y-1">
        <div
          v-for="(entry, idx) in displayedRemnantItems.slice(0, 7)"
          :key="entry.name"
          :title="hoveredDescLines.join('\n') || entry.description.join('\n') || entry.name"
          class="cursor-help rounded px-2 py-1 transition-colors"
          :class="
            hoveredRemnantItem?.name === entry.name
              ? 'border border-sky-400 bg-gray-700 text-white'
              : idx === 0
                ? 'border border-emerald-500 bg-emerald-950 font-semibold text-white'
                : 'bg-gray-800 text-gray-200 hover:bg-gray-750'
          "
          @mouseenter="onHoverRemnantItem(entry)"
          @mouseleave="onLeaveRemnantItem"
        >
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-2">
              <span
                v-if="idx === 0"
                class="rounded bg-emerald-600 px-1.5 py-0.5 text-xs font-bold text-black"
              >
                TOP
              </span>
              <span>{{ entry.name }}</span>
            </div>
            <div class="text-right font-mono text-xs">
              <span
                v-if="entry.divineValue >= 0.9"
                class="font-bold text-amber-300"
              >
                {{ entry.divineValue }} div
              </span>
              <span v-else class="text-emerald-300">
                {{ entry.exaltedValue }} ex
              </span>
            </div>
          </div>
        </div>
      </div>

      <!-- Full In-game Item / Gem / Unique Description Panel on Hover -->
      <div
        v-if="hoveredRemnantItem"
        class="mt-2 rounded border border-sky-700 bg-gray-950 p-2 text-xs text-gray-200"
      >
        <div class="flex items-center justify-between">
          <span class="font-semibold text-sky-300">
            {{ hoveredRemnantItem.name }}
          </span>
          <span v-if="hoveredLoading" class="text-gray-400">
            Loading stats...
          </span>
        </div>
        <div
          v-if="hoveredDescLines.length"
          class="mt-1 space-y-0.5 text-gray-300"
        >
          <div v-for="(line, i) in hoveredDescLines" :key="i">
            {{ line }}
          </div>
        </div>
        <div v-else-if="!hoveredLoading" class="mt-1 text-gray-500">
          No extra stats found for this item.
        </div>
      </div>

      <div class="mt-1.5 text-xs text-gray-400">
        Alt + V to open · Hover item for full stats · Esc or ✕ to close
      </div>
    </div>

    <div
      v-if="showEditingNotification"
      class="widget-default-style mx-auto mt-6 bg-blue-600 p-6 text-center text-base"
      style="
        min-width: 30rem;
        z-index: 998;
        width: fit-content;
        position: absolute;
        left: 0;
        right: 0;
      "
    >
      <i18n-t keypath="reopen_settings">
        <span class="rounded bg-blue-800 px-1">{{ overlayKey }}</span>
      </i18n-t>
    </div>
  </div>
</template>

<script lang="ts">
import {
  defineComponent,
  provide,
  shallowRef,
  watch,
  readonly,
  computed,
  onMounted,
  nextTick,
} from "vue";
import { useI18n } from "vue-i18n";
import { Host } from "@/web/background/IPC";
import { Widget, WidgetManager } from "./interfaces";
import { registry } from "./widget-registry.js";
import { AppConfig, saveConfig, pushHostConfig } from "@/web/Config";
import LoadingAnimation from "./LoadingAnimation.vue";
import {
  usePoeninja,
  fetchItemFullDescription,
} from "@/web/background/Prices";
import { useLeagues } from "@/web/background/Leagues";
import { useClientLog } from "@/web/client-log/client-log";
import DevWidget from "./DevWidget.vue";

type WMID = Widget["wmId"];

export default defineComponent({
  components: {
    LoadingAnimation,
    DevWidget,
  },
  setup() {
    const { searchNinjaByName, queuePricesFetch } = usePoeninja();
    const remnantOpen = shallowRef(false);
    const remnantQuery = shallowRef("");
    const remnantInputRef = shallowRef<HTMLInputElement | null>(null);
    type SearchEntry = ReturnType<typeof searchNinjaByName>[number];
    const hoveredRemnantItem = shallowRef<SearchEntry | null>(null);
    const hoveredDescLines = shallowRef<string[]>([]);
    const hoveredLoading = shallowRef(false);

    async function onHoverRemnantItem(entry: SearchEntry) {
      hoveredRemnantItem.value = entry;
      hoveredDescLines.value = entry.description;
      hoveredLoading.value = true;
      const full = await fetchItemFullDescription(
        entry.rawName,
        entry.description,
      );
      if (hoveredRemnantItem.value?.rawName === entry.rawName) {
        hoveredDescLines.value = full;
        hoveredLoading.value = false;
      }
    }

    function onLeaveRemnantItem() {
      hoveredRemnantItem.value = null;
      hoveredDescLines.value = [];
      hoveredLoading.value = false;
    }

    function closeRemnantScanner() {
      remnantOpen.value = false;
      remnantQuery.value = "";
      onLeaveRemnantItem();
      if (Host.isElectron) {
        Host.sendEvent({
          name: "OVERLAY->MAIN::focus-game",
          payload: undefined,
        });
      }
    }

    const displayedRemnantItems = computed(() => {
      if (!remnantOpen.value || remnantQuery.value.trim().length < 2) {
        return [];
      }
      return searchNinjaByName(remnantQuery.value);
    });

    watch(remnantQuery, () => {
      onLeaveRemnantItem();
    });

    Host.onEvent("MAIN->CLIENT::ocr-text", (e) => {
      if (e.target !== "verisium-remnant") return;
      queuePricesFetch();
      remnantQuery.value = "";
      onLeaveRemnantItem();
      remnantOpen.value = true;
      nextTick(() => {
        remnantInputRef.value?.focus();
      });
    });

    useLeagues().load();
    const { handleLine } = useClientLog();

    const active = shallowRef(!Host.isElectron);
    const gameFocused = shallowRef(false);
    const hideUI = shallowRef(false);
    const showEditingNotification = shallowRef(false);

    watch(active, (active) => {
      if (active) {
        showEditingNotification.value = false;
      }
    });

    const widgets = computed<Widget[]>({
      get() {
        return AppConfig().widgets;
      },
      set(value) {
        AppConfig().widgets = value;
      },
    });
    window.addEventListener("blur", () => {
      nextTick(() => {
        saveConfig();
      });
    });
    window.addEventListener("focus", () => {
      Host.sendEvent({
        name: "CLIENT->MAIN::used-recently",
        payload: { isOverlay: Host.isElectron },
      });
    });

    Host.onEvent("MAIN->CLIENT::config-changed", () => {
      const widget = topmostOrExclusiveWidget.value;
      if (widget.wmType === "settings") {
        hide(widget.wmId);
      }
    });

    Host.onEvent("MAIN->OVERLAY::focus-change", (state) => {
      active.value = state.overlay;
      gameFocused.value = state.game;

      if (active.value === false) {
        remnantOpen.value = false;
        remnantQuery.value = "";
        onLeaveRemnantItem();
        for (const w of widgets.value) {
          if (w.wmFlags.includes("hide-on-blur")) {
            hide(w.wmId);
          }
        }
      } else {
        for (const w of widgets.value) {
          if (w.wmFlags.includes("hide-on-focus")) {
            hide(w.wmId);
          }
        }
      }
    });
    Host.onEvent("MAIN->OVERLAY::visibility", (e) => {
      hideUI.value = !e.isVisible;
    });

    const lineQueue: string[] = [];
    let processing = false;
    Host.onEvent("MAIN->CLIENT::game-log", (e) => {
      lineQueue.push(...e.lines);
      processQueue();
    });
    function processQueue() {
      if (processing) return;
      processing = true;
      while (lineQueue.length) {
        handleLine(lineQueue.shift()!);
      }
      processing = false;
    }

    onMounted(() => {
      nextTick(() => {
        Host.sendEvent({
          name: "CLIENT->MAIN::used-recently",
          payload: { isOverlay: Host.isElectron },
        });
        pushHostConfig();
      });
    });

    const size = (() => {
      const size = shallowRef({
        width: window.innerWidth,
        height: window.innerHeight,
      });
      window.addEventListener("resize", () => {
        size.value = {
          width: window.innerWidth,
          height: window.innerHeight,
        };
      });
      return readonly(size);
    })();

    function show(wmId: WMID) {
      bringToTop(wmId);
      const top = topmostOrExclusiveWidget.value;
      if (top.wmZorder === "exclusive") {
        hide(top.wmId);
      }
      const target = widgets.value.find((w) => w.wmId === wmId);
      if (target) target.wmWants = "show";
    }

    function hide(wmId: WMID) {
      const target = widgets.value.find((w) => w.wmId === wmId);
      if (target) target.wmWants = "hide";
    }

    function remove(wmId: WMID) {
      widgets.value = widgets.value.filter((w) => w.wmId !== wmId);
    }

    function setFlag(
      wmId: WMID,
      flag: Widget["wmFlags"][number],
      state: boolean,
    ) {
      const widget = AppConfig().widgets.find((w) => w.wmId === wmId)!;
      const exists = widget.wmFlags.includes(flag);
      if (!state && exists) {
        widget.wmFlags = widget.wmFlags.filter((f) => f !== flag);
        return true;
      }
      if (state && !exists) {
        widget.wmFlags.push(flag);
        return true;
      }
      return false;
    }

    function bringToTop(wmId: WMID) {
      if (wmId === topmostWidget.value.wmId) return;
      const widget = AppConfig().widgets.find((w) => w.wmId === wmId)!;
      if (widget.wmZorder !== "exclusive") {
        widget.wmZorder = (topmostWidget.value.wmZorder as number) + 1;
      }
    }

    function create(wmType: Widget["wmType"]) {
      const nextId = Math.max(0, ...AppConfig().widgets.map((w) => w.wmId)) + 1;
      AppConfig().widgets.push({
        wmId: nextId,
        wmType,
        wmTitle: "",
        wmWants: "hide",
        wmZorder: null,
        wmFlags: ["uninitialized"],
      });
    }

    const visibilityState = computed(() => {
      let exclusive = AppConfig().widgets.find(
        (w) => w.wmZorder === "exclusive" && w.wmWants === "show",
      );
      if (
        !active.value &&
        exclusive &&
        exclusive.wmFlags.includes("invisible-on-blur")
      ) {
        exclusive = undefined;
      }

      return AppConfig().widgets.map((w) => ({
        wmId: w.wmId,
        isVisible: hideUI.value
          ? active.value &&
            w.wmWants === "show" &&
            w.wmFlags.includes("ignore-ui-visibility")
          : !active.value && w.wmFlags.includes("invisible-on-blur")
            ? false
            : exclusive
              ? w === exclusive
              : w.wmWants === "show",
      }));
    });

    const isOverlayVisible = computed(() => {
      if (!Host.isElectron) return true;
      if (active.value || showEditingNotification.value || AppConfig().logKeys) {
        return true;
      }
      if (remnantOpen.value) return true;
      return visibilityState.value.some((w) => w.isVisible);
    });

    watch(
      isOverlayVisible,
      (curr, prev) => {
        if (curr === prev) return;
        Host.sendEvent({
          name: "OVERLAY->MAIN::render-state",
          payload: { shouldShow: curr },
        });
      },
      { immediate: true },
    );

    const topmostWidget = computed<Widget>(() => {
      return AppConfig()
        .widgets.filter((w) => w.wmZorder !== "exclusive" && w.wmZorder != null)
        .sort((a, b) => (b.wmZorder as number) - (a.wmZorder as number))[0];
    });

    const topmostOrExclusiveWidget = computed<Widget>(() => {
      const exclusive = AppConfig().widgets.find(
        (w) => w.wmZorder === "exclusive" && w.wmWants === "show",
      );
      return exclusive || topmostWidget.value;
    });

    watch(
      topmostOrExclusiveWidget,
      (curr, prev) => {
        showEditingNotification.value = curr.wmType === "settings";
        if (
          prev &&
          prev.wmZorder === "exclusive" &&
          prev.wmType !== "settings"
        ) {
          saveConfig();
        }
      },
      { immediate: false },
    );

    const poePanelWidth = computed(() => {
      if (!Host.isElectron) return 0;
      return size.value.height * (986 / 1600);
    });

    provide<WidgetManager>("wm", {
      poePanelWidth,
      size,
      active,
      widgets: computed(() => AppConfig().widgets),
      show,
      hide,
      remove,
      bringToTop,
      create,
      setFlag,
    });

    function handleBackgroundClick() {
      if (AppConfig().overlayAlwaysClose) {
        Host.sendEvent({
          name: "OVERLAY->MAIN::focus-game",
          payload: undefined,
        });
      } else if (!Host.isElectron) {
        const current = topmostOrExclusiveWidget.value;
        if (current.wmZorder === "exclusive") {
          hide(current.wmId);
        }
      } else if (AppConfig().overlayBackgroundClose) {
        Host.sendEvent({
          name: "OVERLAY->MAIN::focus-game",
          payload: undefined,
        });
      }
    }

    const overlayBackground = computed<string | undefined>(() => {
      if (!active.value) return undefined;
      return AppConfig().overlayBackground;
    });

    function isVisible(wmId: WMID): boolean {
      return visibilityState.value.find((w) => w.wmId === wmId)!.isVisible;
    }

    document.addEventListener("click", (e) => {
      if (e.target instanceof HTMLInputElement && e.target.type === "file") {
        showEditingNotification.value = true;
      }
    });

    function sliceLastLines(text: string, numLines: number) {
      let idx = text.length - 1;
      for (let i = 0; i < numLines; i++) {
        idx = text.lastIndexOf("\n", idx - 1);
        if (idx === -1) return text;
      }
      return text.slice(idx + 1);
    }

    const { t } = useI18n();

    return {
      t,
      poePanelWidth,
      overlayBackground,
      widgets: computed(() => AppConfig().widgets),
      handleBackgroundClick,
      isVisible,
      overlayKey: computed(() => AppConfig().overlayKey),
      get showLogs() {
        return !active.value && AppConfig().logKeys;
      },
      logs: computed(() => sliceLastLines(Host.logs.value, 11)),
      showEditingNotification: computed(
        () => !active.value && showEditingNotification.value,
      ),
      registry,
      isDev: import.meta.env.DEV,
      remnantOpen,
      remnantQuery,
      remnantInputRef,
      hoveredRemnantItem,
      hoveredDescLines,
      hoveredLoading,
      onHoverRemnantItem,
      onLeaveRemnantItem,
      displayedRemnantItems,
      closeRemnantScanner,
    };
  },
});
</script>
