<template>
  <section
    v-if="store.loadedBin"
    class="edit-strip"
    aria-label="ROM editing"
  >
    <div class="edit-actions">
      <strong>{{ store.changes.length }} changed
        {{ store.changes.length === 1 ? "byte" : "bytes" }}</strong>
      <UButton
        color="neutral"
        variant="outline"
        :disabled="!store.canUndo"
        @click="store.undo"
      >
        Undo
      </UButton>
      <UButton
        color="neutral"
        variant="outline"
        :disabled="!store.canRedo"
        @click="store.redo"
      >
        Redo
      </UButton>
      <UButton
        color="neutral"
        variant="ghost"
        :disabled="!store.changes.length"
        @click="confirmReset = !confirmReset"
      >
        Reset edits
      </UButton>
      <UButton
        :disabled="!store.changes.length"
        @click="save"
      >
        Save ROM copy
      </UButton>

      <p>
        Edits stay in memory. Save downloads a new .bin with checksum
        {{ store.checksumNew }}; the original file stays unchanged.
      </p>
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
        color="neutral"
        @click="
          store.resetEdits();
          confirmReset = false;
        "
      >
        Discard edits
      </UButton>
      <UButton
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
    <details v-if="store.changes.length">
      <summary>Review byte changes (original → edited)</summary>
      <div class="change-list">
        <span
          v-for="change in store.changes"
          :key="change.address"
          class="mono"
        >0x{{ change.address.toString(16).padStart(4, "0") }}:
          {{ change.before }} → {{ change.after }}</span>
      </div>
      <p>
        Saving also writes the two checksum bytes at
        {{ store.loadedBin.buffer.byteLength === 65536 ? "0xff00" : "0x1f00" }}.
      </p>
    </details>
  </section>
</template>
<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import UButton from "@nuxt/ui/components/Button.vue";
import { useMainStore } from "@/store";
import { downloadFile } from "@/utils/download";
const store = useMainStore();
const message = ref("");
const confirmReset = ref(false);
watch(
  () => store.loadedBin,
  () => {
    message.value = "";
    confirmReset.value = false;
  }
);
watch(
  () => store.changes,
  () => {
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
