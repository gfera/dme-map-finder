<template>
  <main class="app-main">
    <Aside
      :active-address="activeMap?.dataAddress"
      @select="selectMap"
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
              checksumMatches ? "Checksum matches" : "Checksum mismatch"
            }}
          </UBadge><small>Stored {{ store.checksumCurrent }} · Calculated
            {{ store.checksumNew }}</small>
        </div>
      </section>
      <div
        v-if="store.openedMaps.length"
        class="map-tabs"
        aria-label="Open maps"
      >
        <div
          v-for="map in store.openedMaps"
          :key="map.dataAddress"
          class="map-tab"
          :class="{ selected: activeMap === map }"
        >
          <button
            :aria-pressed="activeMap === map"
            @click="activeAddress = map.dataAddress"
          >
            {{ map.name }}<small>{{ map.dataAddressString }}</small>
          </button>
          <button
            class="close-tab"
            :aria-label="`Close ${map.name} ${map.dataAddressString}`"
            @click="closeMap(map)"
          >
            ×
          </button>
        </div>
      </div>
      <div class="workspace-content">
        <Map
          v-if="activeMap"
          :key="activeMap.dataAddress"
          :map="activeMap"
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
            <span>01 / Discover maps</span><span>02 / Inspect values</span><span>03 / Export to TunerPro</span>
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
import UBadge from "@nuxt/ui/components/Badge.vue";
import { useMainStore } from "@/store";
import type { AsideMap, EcuMap } from "@/models/map";
import Map from "./Map.vue";
import Aside from "./Aside.vue";
const store = useMainStore();
const activeAddress = ref<number>();
const activeMap = computed(
  () =>
    store.openedMaps.find((map) => map.dataAddress === activeAddress.value) ??
    store.openedMaps[0]
);
const checksumMatches = computed(
  () => store.checksumCurrent === store.checksumNew
);
watch(
  () => store.loadedBin,
  () => {
    activeAddress.value = undefined;
  }
);
const selectMap = (item: AsideMap) => {
  if (!item.opened) store.toggleMap(item);
  activeAddress.value = item.map.dataAddress;
};
const closeMap = (map: EcuMap) => {
  const item = store.mapGroups
    .flatMap((group) => group.items)
    .find((item) => item.map === map);
  if (item) store.toggleMap(item);
};
</script>
