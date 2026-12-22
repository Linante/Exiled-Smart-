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

    <!-- Verisium Remnant OCR Price Scanner (Alt + V) -->
    <div
      v-if="remnantResults !== null"
      class="widget-default-style mx-auto mt-6 rounded border border-emerald-600 bg-gray-900 p-3 text-sm text-gray-100 shadow-xl"
      style="
        min-width: 24rem;
        max-width: 34rem;
        z-index: 999;
        position: absolute;
        left: 0;
        right: 0;
      "
    >
      <div
        class="flex items-center justify-between border-b border-gray-700 pb-1.5"
      >
        <span class="font-bold text-emerald-300">
          Verisium Remnant Scanner (poe.ninja)
        </span>
        <button
          class="rounded bg-gray-800 px-2 py-0.5 text-xs text-gray-300 hover:bg-gray-700"
          @click="remnantResults = null"
        >
          ✕
        </button>
      </div>
      <div
        v-if="remnantResults.length === 0"
        class="mt-2 text-xs text-gray-400"
      >
        No matching priced items detected on screen. Make sure reward names are
        visible and press Alt + V again.
      </div>
      <div v-else class="mt-2 space-y-1">
        <div
          v-for="(entry, idx) in remnantResults.slice(0, 6)"
          :key="entry.name"
          class="flex items-center justify-between rounded px-2 py-1"
          :class="
            idx === 0
              ? 'border border-emerald-500 bg-emerald-950 font-semibold text-white'
              : 'bg-gray-800 text-gray-200'
          "
        >
          <div class="flex items-center gap-2">
            <span
              v-if="idx === 0"
              class="rounded bg-emerald-600 px-1.5 py-0.5 text-xs font-bold text-black"
            >
              BEST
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
      <div class="mt-2 text-xs text-gray-400">
        Hotkey: Alt + V · Auto-closes in 15s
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
import { usePoeninja } from "@/web/background/Prices";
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
    const { matchOcrLinesToNinja, queuePricesFetch } = usePoeninja();
    const remnantResults = shallowRef<ReturnType<
      typeof matchOcrLinesToNinja
    > | null>(null);
    let remnantTimer: ReturnType<typeof setTimeout> | undefined;

    Host.onEvent("MAIN->CLIENT::ocr-text", (e) => {
      if (e.target !== "verisium-remnant") return;
      queuePricesFetch();
      remnantResults.value = matchOcrLinesToNinja(e.paragraphs);
      if (remnantTimer) clearTimeout(remnantTimer);
      remnantTimer = setTimeout(() => {
        remnantResults.value = null;
      }, 15000);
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
    // Логика размера окна, управления виджетами, хуки видимости и return-объект Vue-компонента
    // Полную реализацию 3-й части смотрите в исходном репозитории OverlayWindow.vue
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
      remnantResults,
    };
  },
});
</script>
