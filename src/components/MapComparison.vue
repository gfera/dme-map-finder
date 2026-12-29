<template>
  <div class="comparison-bar">
    <template v-if="combined">
      Open LOW or HIGH to compare and copy its physical table.
    </template>
    <template v-else-if="match?.candidates.length">
      <label for="reference-map">Reference</label>
      <select
        id="reference-map"
        :value="comparison?.source.dataAddress ?? ''"
        @change="store.selectReference(address, Number(($event.target as HTMLSelectElement).value))"
      >
        <option
          disabled
          value=""
        >
          Select a table…
        </option>
        <option
          v-for="candidate in match.candidates"
          :key="candidate.dataAddress"
          :value="candidate.dataAddress"
        >
          {{ candidate.dataAddressString }} · {{ candidate.xAxis.count }} × {{ candidate.yAxis.count }} · {{ getMapInfo(candidate).selectionLabel }}
        </option>
      </select>
      <template v-if="comparison">
        <span v-if="!comparison.sameShape">Different dimensions · compare in {{ comparison.source.yAxis.count > 1 ? "2D or 3D" : "2D" }}</span>
        <span v-else-if="!comparison.changes.length">Identical values and axes</span>
        <template v-else>
          <span>{{ comparison.dataCount }} different data {{ comparison.dataCount === 1 ? "byte" : "bytes" }}</span>
          <span
            v-if="comparison.axesDiffer && tableView"
            class="pair-warning"
          >Axes differ · compared by position</span>
          <span
            v-if="!confirming && tableView"
            class="reference-key"
          >Reference below</span>
          <span v-if="!tableView">See Table to copy values</span>
          <UButton
            v-else-if="!confirming"
            size="xs"
            color="neutral"
            variant="outline"
            @click="confirming = true"
          >
            {{ comparison.axesDiffer ? "Copy table + axes" : "Copy table" }}
          </UButton>
          <template v-else>
            <strong>Replace {{ comparison.changes.length }} {{ comparison.changes.length === 1 ? "byte" : "bytes" }}{{ comparison.axesDiffer ? ", including breakpoints" : "" }}?</strong>
            <UButton
              size="xs"
              @click="copy"
            >
              Confirm copy
            </UButton>
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              @click="confirming = false"
            >
              Cancel
            </UButton>
          </template>
        </template>
      </template>
      <span v-else>Check the coding branch before choosing a source.</span>
    </template>
    <span v-else>No reference with matching name, axis types and scales.</span>
    <span
      v-if="error"
      role="alert"
    >{{ error }}</span>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import UButton from "@nuxt/ui/components/Button.vue";
import { useMainStore } from "@/store";
import { getMapInfo } from "@/utils/map-info";
const props = defineProps<{
  address: number;
  combined: boolean;
  tableView: boolean;
}>();
const store = useMainStore();
const match = computed(() => store.reference?.matches.get(props.address));
const comparison = computed(() => store.comparisons.get(props.address));
const confirming = ref(false);
const error = ref("");
watch([comparison, () => props.combined, () => props.tableView], () => {
  confirming.value = false;
  error.value = "";
});
const copy = () => {
  try {
    store.copyTable(props.address, comparison.value?.axesDiffer);
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "Copy failed.";
  }
};
</script>
