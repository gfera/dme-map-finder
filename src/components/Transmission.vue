<template>
  <UButton
    v-if="store.coding"
    color="neutral"
    variant="outline"
    @click="open"
  >
    Transmission · {{ transmissionName(store.coding.variant) }} {{ codingText(store.coding) }}
  </UButton>
  <span
    v-else
    class="eyebrow"
  >Transmission unknown</span>
  <dialog
    ref="dialog"
    aria-labelledby="transmission-title"
    @close="confirming = false"
  >
    <header>
      <h2 id="transmission-title">
        Transmission variant
      </h2>
      <UButton
        color="neutral"
        variant="ghost"
        @click="dialog?.close()"
      >
        Close
      </UButton>
    </header>
    <p
      v-if="error"
      role="alert"
    >
      {{ error }}
    </p>
    <template v-if="store.coding && store.comparison && target">
      <p>
        {{ store.fileName }} · {{ transmissionName(store.coding.variant) }}
        <b class="mono">{{ codingText(store.coding) }}</b> at {{ hex(store.coding.recordAddress) }}
      </p>
      <p>
        Inferred from coding bit 0x02 and the input mask. These are firmware paths.
        Actual wiring and engine behavior have not been verified.
      </p>
      <h3>Variant-specific maps</h3>
      <p>Open an address to edit its map. Expand a row to compare raw bytes in column order.</p>
      <div class="columns">
        <b
          v-for="side in sides"
          :key="side"
        >
          {{ transmissionName(store.comparison[side].coding.variant) }}
          · {{ codingText(store.comparison[side].coding) }}
        </b>
      </div>
      <p v-if="!rows.length">
        No exclusive maps identified.
      </p>
      <section
        v-for="row in rows"
        :key="row.manual?.dataAddress ?? row.automatic?.dataAddress"
      >
        <div class="columns">
          <div
            v-for="side in sides"
            :key="side"
          >
            <button
              v-if="row[side]"
              class="link"
              @click="select(row[side].dataAddress)"
            >
              {{ hex(row[side].address) }} · {{ row[side].name }}
            </button>
            <span v-else>No unique match</span>
          </div>
        </div>
        <details>
          <summary>Compare values · {{ difference(row.manual, row.automatic) }}</summary>
          <div class="columns mono">
            <div
              v-for="side in sides"
              :key="side"
            >
              <template v-if="row[side]">
                X · {{ row[side].xAxis.rawValues.join(" ") }}<br>
                <template v-if="row[side].yAxis.rawValues.length">
                  Y · {{ row[side].yAxis.rawValues.join(" ") }}<br>
                </template>
                Data · {{ row[side].rawValues.join(" ") }}
              </template>
            </div>
          </div>
        </details>
      </section>
      <h3>Idle targets · current variant</h3>
      <p v-if="idle.length">
        Flags 04 and 06 select the coolant curves. Values are target RPM before overrides.
      </p>
      <p v-else>
        Idle selector conditions could not be verified in this firmware.
      </p>
      <section
        v-for="map in idle"
        :key="map.dataAddress"
        class="columns"
      >
        <button
          class="link"
          @click="select(map.dataAddress)"
        >
          {{ hex(map.address) }} · {{ idleCondition(map) }}
        </button>
        <span class="mono">{{ map.values.join(" / ") }} rpm</span>
      </section>
      <footer>
        <p v-if="confirming">
          Change {{ codingText(store.coding) }} to {{ codingText(target) }} in memory?
          This changes three bytes at {{ hex(target.recordAddress) }}–{{ hex(target.recordAddress + 2) }}
          and can switch fuel, ignition and idle maps. Verify compatibility before use.
        </p>
        <UButton
          v-if="!confirming"
          @click="confirming = true"
        >
          Switch to {{ transmissionName(target.variant) }} · {{ codingText(target) }}
        </UButton>
        <template v-else>
          <UButton @click="apply">
            Apply to working copy
          </UButton>
          <UButton
            color="neutral"
            variant="ghost"
            @click="confirming = false"
          >
            Cancel
          </UButton>
        </template>
      </footer>
    </template>
  </dialog>
</template>
<script setup lang="ts">
import { computed, ref, watch } from "vue";
import UButton from "@nuxt/ui/components/Button.vue";
import { useMainStore } from "@/store";
import { codingText, transmissionName, transmissionRows } from "@/utils/transmission";
import { idleCondition } from "@/utils/map-roles";
import type { EcuMap } from "@/models/map";

const difference = (a?: EcuMap, b?: EcuMap) => {
  if (!a || !b) return "Single map";
  const axesMatch = a.xAxis.rawValues.join() === b.xAxis.rawValues.join() &&
    a.yAxis.rawValues.join() === b.yAxis.rawValues.join();
  if (!axesMatch) return "Different axes";
  const count = a.rawValues.filter((value, index) => value !== b.rawValues[index]).length;
  return count ? `${count} of ${a.rawValues.length} cells differ` : "Identical bytes";
};

const emit = defineEmits<{ select: [address: number] }>();
const store = useMainStore();
const dialog = ref<HTMLDialogElement>();
const confirming = ref(false);
const error = ref("");
const hex = (n: number) => "0x" + n.toString(16).padStart(4, "0");
const sides = ["manual", "automatic"] as const;
const target = computed(() => store.coding && store.comparison &&
  (store.coding.variant === store.comparison.manual.coding.variant
    ? store.comparison.automatic : store.comparison.manual).coding);
const maps = computed(() => store.mapGroups.flatMap(group => group.items.map(item => item.map)));
const rows = computed(() => store.comparison ? transmissionRows(maps.value, store.comparison) : []);
const idle = computed(() => maps.value.filter(map =>
  idleCondition(map) && map.usage?.selection.status === "active"));
watch(() => store.loadedBin, () => dialog.value?.close());
const open = () => {
  error.value = "";
  dialog.value?.showModal();
  try {
    store.prepareComparison();
    if (!store.comparison) error.value = "Could not resolve both coding paths. Editing is disabled.";
  } catch {
    error.value = "Transmission analysis failed. Editing is disabled.";
  }
};
const select = (address: number) => {
  dialog.value?.close();
  emit("select", address);
};
const apply = () => {
  try {
    store.switchTransmission();
    dialog.value?.close();
  } catch (e) {
    error.value = e instanceof Error ? e.message : "Coding change failed.";
  }
};
</script>
<style scoped>
dialog { margin: auto; width: min(760px, 94vw); max-height: 88vh; padding: 20px 24px 0; border-radius: 14px; color: #233e40; font-size: 13px; }
dialog::backdrop { background: #11293270; }
header { display: flex; justify-content: space-between; align-items: center; }
h2 { font-weight: 650; font-size: 20px; }
h3 { margin: 20px 0 6px; font-weight: 650; font-size: 15px; }
p { margin: 8px 0; }
section { border-top: 1px solid #dbe6e4; padding: 8px 0; }
.columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; overflow-wrap: anywhere; }
.link, summary { color: #006954; cursor: pointer; text-align: left; }
.link:hover { text-decoration: underline; }
summary { font-size: 12px; }
footer { background: white; border-top: 1px solid #dbe6e4; position: sticky; bottom: 0; padding: 14px 0; }
</style>
