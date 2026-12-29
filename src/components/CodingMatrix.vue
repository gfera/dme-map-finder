<template>
  <details
    v-if="matrix"
    class="coding-matrix"
  >
    <summary>
      Coding matrix · {{ current }} selected · {{ compatible }}
    </summary>
    <p>
      {{ matrix.bits.length ? "Selection depends on BA bits " + matrix.bits.join(", ") + "." : "Same result for all BA values." }}
      BA is the first coding byte. Examples preserve the other bits and BB.
      Profiles group possible selector paths. Live conditions can narrow them further.
    </p>
    <div class="matrix-scroll">
      <table>
        <thead>
          <tr>
            <th>Profile</th>
            <th>BA &amp; 0x1E</th>
            <th>Example BA / BB</th>
            <th>This map</th>
            <th>Alternatives</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in matrix.rows"
            :key="row.id"
            :class="{ current: row.current }"
          >
            <th scope="row">
              {{ row.id }} {{ row.current ? "· Current" : "" }}
            </th>
            <td>{{ row.masks.map(hex).join(", ") }}</td>
            <td>{{ hex(row.current ? usage.coding.variant : (usage.coding.variant & ~0x1e) | row.masks[0]) }} / {{ hex(usage.coding.options) }}</td>
            <td>{{ row.compatible ? "Path found" : "No path found" }}</td>
            <td>
              <button
                v-for="alt in matches[row.id]"
                :key="alt.dataAddress"
                type="button"
                :title="alt.name"
                @click="$emit('select', alt.dataAddress)"
              >
                {{ alt.dataAddressString }}
              </button>
              <span v-if="!matches[row.id].length">—</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </details>
</template>

<script setup lang="ts">
import { computed } from "vue";
import type { EcuMap } from "@/models/map";
import type { MapUsage } from "@/utils/map-usage";
import { codingRows } from "@/utils/firmware-usage";
import { useMainStore } from "@/store";

const props = defineProps<{ usage: MapUsage; alternatives: EcuMap[] }>();
defineEmits<{ select: [address: number] }>();
const store = useMainStore();
const hex = (byte: number) => byte.toString(16).toUpperCase().padStart(2, "0");
const matrix = computed(() => codingRows(store.profiles, props.usage));
const current = computed(() => matrix.value?.rows.find(row => row.current)?.id);
const compatible = computed(() => {
  const rows = matrix.value?.rows ?? [];
  const ids = rows.filter(row => row.compatible).map(row => row.id);
  if (!ids.length) return "No selector recovered";
  return ids.length === rows.length ? "All profiles" : "Compatible with " + ids.join(", ");
});
const matches = computed(() => Object.fromEntries(
  (store.profiles ?? []).map(({id, lists}) => [
    id, props.alternatives.filter(map => map.usage?.selection.slots.some(slot => lists.has(slot.list)))
  ])
));
</script>

<style scoped>
.coding-matrix { margin: 10px 0; }
.matrix-scroll { overflow-x: auto; margin-top: 8px; }
table { width: 100%; text-align: left; white-space: nowrap; }
th, td { padding: 4px 8px; border-bottom: 1px solid #e2e8f0; }
thead { background: #f1f5f9; }
.current { background: #ccfbf1; color: #134e4a; }
button { color: #0f766e; text-decoration: underline; margin-right: 6px; cursor: pointer; }
</style>
