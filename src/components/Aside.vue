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
    <div class="map-list">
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
          <span>{{ item.map.name }}</span><small>{{ item.map.dataAddressString }}
            <span
              v-if="item.opened"
              aria-label="Open"
            >•</span></small>
        </button>
      </section>
      <p
        v-if="!groups.length"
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
import type { AsideMap } from "@/models/map";
defineProps<{ activeAddress?: number }>();
defineEmits<{ select: [item: AsideMap] }>();
const store = useMainStore();
const search = ref("");
const category = ref("");
watch(
  () => store.loadedBin,
  () => {
    search.value = "";
    category.value = "";
  }
);
const availableGroups = computed(() =>
  store.mapGroups.filter((group) => group.items.length)
);
const groups = computed(() =>
  availableGroups.value
    .filter((group) => !category.value || group.name === category.value)
    .map((group) => ({
      name: group.name,
      items: group.items.filter(({ map }) =>
        `${map.name} ${map.dataAddressString}`
          .toLowerCase()
          .includes(search.value.trim().toLowerCase())
      ),
    }))
    .filter((group) => group.items.length)
);
const filteredCount = computed(() =>
  groups.value.reduce((total, group) => total + group.items.length, 0)
);
</script>
