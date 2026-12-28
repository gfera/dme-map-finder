<template>
  <aside
    class="map-sidebar"
    aria-label="Map browser"
  >
    <div class="sidebar-heading">
      <span class="eyebrow">LIBRARY</span><UBadge
        color="neutral"
        variant="soft"
      >
        {{ store.maps.length }}
      </UBadge>
    </div>
    <h2>Calibration maps</h2>
    <UInput
      v-model="search"
      class="search-input"
      placeholder="Search name or address…"
      aria-label="Search maps"
    />
    <label
      class="filter-label"
      for="category"
    >Category</label>
    <select
      id="category"
      v-model="category"
      class="category-select"
    >
      <option value="">
        All categories
      </option>
      <option
        v-for="group in availableGroups"
        :key="group.name"
        :value="group.name"
      >
        {{ group.name }}
      </option>
    </select>
    <label
      class="filter-label"
      for="map-kind"
    >Show</label>
    <select
      id="map-kind"
      v-model="kind"
      class="category-select"
    >
      <option value="">
        All tables
      </option>
      <option value="calibration">
        Calibration data (exclude axes)
      </option>
      <option value="temperature">
        Temperature related
      </option>
      <option value="linked">
        Firmware-linked purpose
      </option>
      <option value="unknown">
        Unknown output units
      </option>
      <option value="coding">
        Coding path found
      </option>
      <option value="other-coding">
        Other coding branch
      </option>
      <option value="axis">
        Axis breakpoints
      </option>
    </select>
    <div class="map-list">
      <section
        v-if="shortcuts.length"
        class="map-group pair-shortcuts"
        aria-label="Combined maps"
      >
        <h3>Combined views <span>LOW + HIGH</span></h3>
        <button
          v-for="pair in shortcuts"
          :key="pair.low.dataAddress"
          class="map-link"
          :class="{ active: combinedAddress === pair.low.dataAddress }"
          :aria-pressed="combinedAddress === pair.low.dataAddress"
          @click="$emit('combine', pair.low.dataAddress)"
        >
          <span>{{ pair.name }} · LOW + HIGH</span>
          <small>{{ pair.low.xAxis.count }} × {{ pair.low.yAxis.count + pair.high.yAxis.count - 1 }}</small>
        </button>
      </section>
      <section
        v-for="group in groups"
        :key="group.name"
        class="map-group"
      >
        <h3>
          {{ group.name }} <span>{{ group.items.length }}</span>
        </h3>
        <button
          v-for="item in group.items"
          :key="item.map.dataAddress"
          class="map-link"
          :class="{
            active: activeAddress === item.map.dataAddress,
            'axis-link': item.map.isAxis,
          }"
          :aria-pressed="activeAddress === item.map.dataAddress"
          @click="$emit('select', item)"
        >
          <span>{{ item.map.name
          }}<small class="map-confidence">{{ getMapInfo(item.map).confidence
          }}{{
            temperatureInputs(item.map).length ? " · Temperature" : ""
          }}</small><small
            v-if="item.map.usage"
            class="map-confidence"
          >{{
            getMapInfo(item.map).selectionLabel
          }}</small></span><small>{{ item.map.dataAddressString }}
            <span
              v-if="item.opened"
              aria-label="Open"
            >•</span></small>
        </button>
      </section>
      <p
        v-if="!groups.length && !shortcuts.length"
        class="sidebar-empty"
      >
        {{
          store.loadedBin
            ? "No maps match your filters."
            : "Open a ROM to explore its maps."
        }}
      </p>
    </div>
    <div class="sidebar-footer">
      <span class="status-dot" />
      {{
        store.loadedBin ? `${filteredCount} maps in view` : "Waiting for a ROM"
      }}
    </div>
  </aside>
</template>
<script setup lang="ts">
import { computed, ref, watch } from "vue";
import UInput from "@nuxt/ui/components/Input.vue";
import UBadge from "@nuxt/ui/components/Badge.vue";
import { useMainStore } from "@/store";
import { getMapInfo, temperatureInputs } from "@/utils/map-info";
import type { AsideMap } from "@/models/map";
defineProps<{ activeAddress?: number; combinedAddress?: number }>();
defineEmits<{ select: [item: AsideMap]; combine: [address: number] }>();
const store = useMainStore();
const search = ref("");
const category = ref("");
const kind = ref("");
watch(
  () => store.loadedBin,
  () => {
    search.value = "";
    category.value = "";
    kind.value = "";
  }
);
const availableGroups = computed(() =>
  store.mapGroups.filter((group) => group.items.length)
);
const shortcuts = computed(() =>
  store.pairs.filter(
    ({ active, name, low, high }) =>
      active &&
      (!category.value || category.value === name) &&
      (!kind.value ||
        kind.value === "calibration" ||
        (kind.value === "coding" && low.usage?.selection.status === "active") ||
        (kind.value === "linked" && low.interpretation)) &&
      `combined ${name} low + high ${low.name} ${high.name} ${low.dataAddressString} ${high.dataAddressString}`
        .toLowerCase()
        .includes(search.value.trim().toLowerCase())
  )
);
const groups = computed(() =>
  availableGroups.value
    .filter((group) => !category.value || group.name === category.value)
    .map((group) => ({
      name: group.name,
      items: group.items.filter(({ map }) => {
        const info = getMapInfo(map);
        const matchesKind =
          !kind.value ||
          (kind.value === "coding" &&
            map.usage?.selection.status === "active") ||
          (kind.value === "other-coding" &&
            map.usage?.selection.status === "inactive-variant") ||
          (kind.value === "calibration" && !map.isAxis) ||
          (kind.value === "axis" && map.isAxis) ||
          (kind.value === "temperature" && info.temperatures.length > 0) ||
          (kind.value === "linked" && info.confidence === "Firmware-linked") ||
          (kind.value === "unknown" && map.converter.name === "Unknown");
        return (
          matchesKind &&
          `${map.name} ${map.dataAddressString} ${map.xAxis.label} ${
            map.yAxis.label
          } ${info.temperatures.join(" ")} ${info.unit}`
            .toLowerCase()
            .includes(search.value.trim().toLowerCase())
        );
      }),
    }))
    .filter((group) => group.items.length)
);
const filteredCount = computed(() =>
  groups.value.reduce((total, group) => total + group.items.length, 0)
);
</script>
