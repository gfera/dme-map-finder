<template>
  <main class="app-main">
    <Aside
      :active-address="activePair ? undefined : activeMap?.dataAddress"
      :combined-address="activePair?.low.dataAddress"
      @select="selectMap"
      @combine="selectAddress($event, true)"
    />
    <div class="workspace">
      <section
        v-if="store.loadedBin"
        class="rom-strip"
        aria-label="ROM information"
      >
        <div>
          <span class="eyebrow">LOADED ROM</span><strong>{{ store.fileName }}</strong>
        </div>
        <div>
          <span class="eyebrow">ECU NUMBER</span><strong class="mono">{{ store.ecuNumber || "Unknown" }}</strong>
        </div>
        <div>
          <span class="eyebrow">ROM SIZE</span><strong>{{ store.loadedBin.buffer.byteLength / 1024 }} KB</strong>
        </div>
        <div class="checksum">
          <UBadge
            :color="checksumMatches ? 'success' : 'warning'"
            variant="subtle"
          >
            {{
              store.changes.length
                ? "Checksum updates on save"
                : checksumMatches
                  ? "Checksum matches"
                  : "Checksum mismatch"
            }}
          </UBadge><small>Stored {{ store.checksumCurrent }} · Calculated
            {{ store.checksumNew }}</small>
        </div>
        <Transmission @select="selectAddress" />
      </section>
      <RomEdits />
      <div
        v-if="store.openedMaps.length"
        class="map-tabs"
        aria-label="Open maps"
      >
        <UContextMenu
          v-for="map in store.openedMaps"
          :key="map.dataAddress"
          :items="tabMenuItems(map)"
        >
          <div
            class="map-tab"
            :class="{ selected: activeMap === map }"
          >
            <button
              :aria-pressed="activeMap === map"
              @click="activeAddress = map.dataAddress"
            >
              {{ tabName(map) }}<small>{{ tabAddress(map) }}</small>
            </button>
            <button
              class="close-tab"
              :aria-label="`Close ${tabName(map)} ${tabAddress(map)}`"
              @click="closeMap(map)"
            >
              ×
            </button>
          </div>
        </UContextMenu>
      </div>
      <div class="workspace-content">
        <Map
          v-if="activeMap"
          :key="activeMap.dataAddress"
          :map="activeMap"
          :pair="activePair"
          @combine="toggleCombined(activeMap)"
          @select-address="selectAddress"
        />
        <section
          v-else
          class="empty-state"
        >
          <div
            class="empty-grid"
            aria-hidden="true"
          >
            <span
              v-for="n in 25"
              :key="n"
              :style="{ opacity: 0.15 + n / 35 }"
            />
          </div>
          <span class="eyebrow">YOUR CALIBRATION WORKSPACE</span>
          <h1>
            {{
              store.loadedBin
                ? "Find the map behind the numbers."
                : "Explore your engine’s calibration."
            }}
          </h1>
          <p>
            {{
              store.loadedBin
                ? "Choose a map from the library to inspect its axes and values. Open more maps to switch between them in tabs."
                : "Open a 32 KB or 64 KB Motronic ROM to discover ignition, fuel, sensor, and RPM limit maps."
            }}
          </p>
          <div class="empty-features">
            <span>01 / Discover maps</span><span>02 / Inspect values</span><span>03 / Edit & save ROM</span>
          </div>
          <small>Your ROM stays on this device. The original file is never
            modified.</small>
        </section>
      </div>
      <footer class="workspace-footer">
        <span>Motronic 1.x <span class="footer-divider">/</span> Calibration
          explorer</span><span>{{
          store.loadedBin
            ? `${store.maps.length} maps detected`
            : "32 KB & 64 KB ROM support"
        }}</span>
      </footer>
    </div>
  </main>
</template>
<script setup lang="ts">
import { computed, ref, watch } from "vue";
import UContextMenu from "@nuxt/ui/components/ContextMenu.vue";
import UBadge from "@nuxt/ui/components/Badge.vue";
import { useMainStore } from "@/store";
import type { AsideMap, EcuMap } from "@/models/map";
import Map from "./Map.vue";
import Aside from "./Aside.vue";
import RomEdits from "./RomEdits.vue";
import Transmission from "./Transmission.vue";
const store = useMainStore();
const activeAddress = ref<number>();
const combined = ref(new Set<number>());
const pairFor = (map: EcuMap) =>
  store.pairs.find(({ low, high }) => low === map || high === map);
const combinedPair = (map: EcuMap) =>
  combined.value.has(map.dataAddress) ? pairFor(map) : undefined;
const tabName = (map: EcuMap) => {
  const pair = combinedPair(map);
  return pair ? `${pair.name} LOW + HIGH` : map.name;
};
const tabAddress = (map: EcuMap) => {
  const pair = combinedPair(map);
  return pair
    ? `${pair.low.dataAddressString} / ${pair.high.dataAddressString}`
    : map.dataAddressString;
};
const toggleCombined = (map: EcuMap) => {
  if (combined.value.delete(map.dataAddress)) return;
  const pair = pairFor(map);
  if (!pair) return;
  combined.value.delete(pair.low.dataAddress);
  combined.value.delete(pair.high.dataAddress);
  combined.value.add(map.dataAddress);
};
const activeMap = computed(
  () =>
    store.openedMaps.find((map) => map.dataAddress === activeAddress.value) ??
    store.openedMaps[0]
);
const activePair = computed(
  () => activeMap.value && combinedPair(activeMap.value)
);
watch(
  () => store.openedMaps,
  (maps) => {
    for (const address of combined.value)
      if (!maps.some((map) => map.dataAddress === address))
        combined.value.delete(address);
  }
);
const checksumMatches = computed(
  () => store.checksumCurrent === store.checksumNew
);
watch(
  () => store.loadedBin,
  () => {
    activeAddress.value = undefined;
    combined.value.clear();
  }
);
const selectMap = (item: AsideMap) => {
  if (!item.opened) store.toggleMap(item);
  activeAddress.value = item.map.dataAddress;
  combined.value.delete(item.map.dataAddress);
};
const selectAddress = (address: number, combine = false) => {
  const item = store.mapGroups
    .flatMap((group) => group.items)
    .find((item) => item.map.dataAddress === address);
  if (!item) return;
  if (combine) {
    const open = store.openedMaps.find(
      (map) => combinedPair(map)?.low === item.map
    );
    if (open) {
      activeAddress.value = open.dataAddress;
      return;
    }
  }
  selectMap(item);
  if (combine) toggleCombined(item.map);
};
const tabMenuItems = (map: EcuMap) => [
  { label: "Close all tabs", onSelect: () => store.closeTabs("all") },
  {
    label: "Close tabs to the right",
    disabled: store.openedMaps.indexOf(map) === store.openedMaps.length - 1,
    onSelect: () => store.closeTabs("right", map),
  },
  {
    label: "Close tabs to the left",
    disabled: store.openedMaps.indexOf(map) === 0,
    onSelect: () => store.closeTabs("left", map),
  },
];
const closeMap = (map: EcuMap) => {
  const item = store.mapGroups
    .flatMap((group) => group.items)
    .find((item) => item.map === map);
  if (item) store.toggleMap(item);
};
</script>
