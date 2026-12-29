<template>
  <section
    v-if="store.loadedBin"
    class="rom-strip"
    aria-label="ROM information and editing"
  >
    <div class="rom-summary">
      <div class="rom-facts">
        <button
          v-if="libraryHidden"
          class="library-toggle"
          aria-controls="map-library"
          @click="$emit('show-library')"
        >
          Show library
        </button>
        <div class="rom-file">
          <span class="eyebrow">Loaded ROM</span>
          <strong :title="store.fileName">{{ store.fileName }}</strong>
        </div>
        <div>
          <span class="eyebrow">ECU number</span>
          <strong class="mono">{{ store.ecuNumber || "Unknown" }}</strong>
        </div>
        <div>
          <span class="eyebrow">Size</span>
          <strong>{{ store.loadedBin.buffer.byteLength / 1024 }} KB</strong>
        </div>
        <div class="checksum">
          <span :class="{ 'pair-warning': store.checksumCurrent !== store.checksumNew }">
            {{ store.changes.length ? "Checksum on save" : store.checksumCurrent === store.checksumNew ? "Checksum matches" : "Checksum mismatch" }}
          </span>
          <strong
            class="mono"
            title="Stored → calculated"
          >{{ store.checksumCurrent }} → {{ store.checksumNew }}</strong>
        </div>
        <Transmission @select="$emit('select-address', $event)" />
      </div>
      <div class="edit-actions">
        <button
          class="change-count"
          :disabled="!store.changes.length"
          :aria-expanded="review"
          @click="review = !review"
        >
          {{ store.changes.length }} changed {{ store.changes.length === 1 ? "byte" : "bytes" }}
          <span v-if="store.changes.length">{{ review ? "▴" : "▾" }}</span>
        </button>
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          :disabled="!store.canUndo"
          @click="store.undo"
        >
          Undo
        </UButton>
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          :disabled="!store.canRedo"
          @click="store.redo"
        >
          Redo
        </UButton>
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          :disabled="!store.changes.length"
          @click="confirmReset = !confirmReset"
        >
          Reset edits
        </UButton>
        <UButton
          size="xs"
          :disabled="!store.changes.length"
          @click="save"
        >
          Save ROM copy
        </UButton>
      </div>
    </div>
    <div
      v-if="store.reference"
      class="reference-strip"
    >
      <strong>Comparing with {{ store.reference.name }}</strong>
      <span>ECU {{ store.reference.ecu || "Unknown" }}</span>
      <span>{{ store.comparisons.size }} matched · {{ different }} different · {{ store.maps.length - store.comparisons.size }} unmatched</span>
      <UButton
        size="xs"
        color="neutral"
        variant="ghost"
        @click="store.clearReference"
      >
        Remove comparison ×
      </UButton>
    </div>
    <p v-if="store.loadedBin.buffer.byteLength === 65536">
      64 KB checksum support is based on the single available firmware sample.
    </p>
    <div
      v-if="confirmReset"
      class="edit-actions"
    >
      <span>Discard all current edits?</span>
      <UButton
        size="xs"
        color="neutral"
        @click="
          store.resetEdits();
          confirmReset = false;
        "
      >
        Discard edits
      </UButton>
      <UButton
        size="xs"
        color="neutral"
        variant="ghost"
        @click="confirmReset = false"
      >
        Keep edits
      </UButton>
    </div>
    <p
      v-if="message"
      role="status"
    >
      {{ message }}
    </p>
    <div v-if="review && store.changes.length">
      <strong>Byte changes · original → edited</strong>
      <div class="change-list">
        <span
          v-for="change in store.changes"
          :key="change.address"
          class="mono"
        >0x{{ change.address.toString(16).padStart(4, "0") }}:
          {{ change.before }} → {{ change.after }}</span>
      </div>
      <p>
        Saving downloads a new file and writes the two checksum bytes at
        {{ store.loadedBin.buffer.byteLength === 65536 ? "0xff00" : "0x1f00" }}.
      </p>
    </div>
  </section>
</template>
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import UButton from "@nuxt/ui/components/Button.vue";
import { useMainStore } from "@/store";
import { downloadFile } from "@/utils/download";
import Transmission from "./Transmission.vue";
defineProps<{ libraryHidden: boolean }>();
defineEmits<{ "show-library": []; "select-address": [address: number] }>();
const store = useMainStore();
const review = ref(false);
const different = computed(
  () =>
    Array.from(store.comparisons.values()).filter((c) => c.different)
      .length
);
const message = ref("");
const confirmReset = ref(false);
watch(
  () => store.loadedBin,
  () => {
    message.value = "";
    review.value = false;
    confirmReset.value = false;
  }
);
watch(
  () => store.changes,
  () => {
    if (!store.changes.length) review.value = false;
    confirmReset.value = false;
    message.value = "";
  }
);
const save = () => {
  try {
    const name = store.fileName.replace(/\.bin$/i, "") + "-modified.bin";
    downloadFile(name, store.exportRom(), "application/octet-stream");
    message.value = `Download requested: ${name}. Current edits remain available for review and undo.`;
  } catch (error) {
    message.value =
      error instanceof Error ? error.message : "ROM export failed.";
  }
};
const beforeUnload = (event: BeforeUnloadEvent) => {
  if (store.changes.length) {
    event.preventDefault();
    event.returnValue = "";
  }
};
onMounted(() => window.addEventListener("beforeunload", beforeUnload));
onUnmounted(() => window.removeEventListener("beforeunload", beforeUnload));
</script>
