<template>
  <header class="app-header">
    <div class="brand">
      <span class="brand-mark">M</span>
      <div>
        <strong>Motronic<span class="brand-light"> / Map Finder</span></strong>
        <p>BMW M42 / M43 · Bosch Motronic 1.x</p>
      </div>
    </div>
    <div class="header-actions">
      <span class="local-label"><span class="status-dot" /> Local ROM editor</span>
      <input
        ref="fileInput"
        class="sr-only"
        type="file"
        accept=".bin"
        aria-label="Select ROM file"
        @change="openFile($event)"
      >
      <UButton
        color="neutral"
        variant="outline"
        :loading="loading"
        @click="fileInput?.click()"
      >
        Open ROM
      </UButton>
      <template v-if="store.loadedBin">
        <input
          ref="referenceInput"
          type="file"
          class="sr-only"
          accept=".bin"
          aria-label="Select comparison ROM"
          @change="openFile($event, true)"
        >
        <UButton
          color="neutral"
          variant="outline"
          :disabled="loading"
          @click="referenceInput?.click()"
        >
          {{ store.reference ? "Replace comparison" : "Compare ROM" }}
        </UButton>
      </template>
      <XDF />
    </div>
  </header>
  <div
    v-if="pendingFile"
    class="edit-strip"
  >
    <p>
      There are {{ store.changes.length }} changed bytes in memory. Open
      {{ pendingFile.name }} and discard these edits?
    </p>
    <UButton
      color="neutral"
      @click="loadPending"
    >
      Discard edits and open
    </UButton>
    <UButton
      color="neutral"
      variant="ghost"
      @click="pendingFile = null"
    >
      Keep editing
    </UButton>
  </div>
  <div
    v-if="error || store.loadError"
    class="load-error"
    role="alert"
  >
    {{ error || store.loadError }}
  </div>
</template>
<script setup lang="ts">
import { ref } from "vue";
import UButton from "@nuxt/ui/components/Button.vue";
import XDF from "./xdf/Main.vue";
import { useMainStore } from "@/store";
const store = useMainStore();
const referenceInput = ref<HTMLInputElement>();
const fileInput = ref<HTMLInputElement>();
const loading = ref(false);
const error = ref("");
const pendingFile = ref<{ name: string; buffer: ArrayBuffer } | null>(null);
const loadPending = () => {
  if (pendingFile.value) store.loadFile(pendingFile.value);
  pendingFile.value = null;
};
const openFile = async (event: Event, compare = false) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  loading.value = true;
  error.value = "";
  try {
    const payload = { name: file.name, buffer: await file.arrayBuffer() };
    pendingFile.value = null;
    if (compare) store.loadReference(payload);
    else if (store.changes.length) pendingFile.value = payload;
    else store.loadFile(payload);
  } catch {
    error.value = "This file could not be read. Please try opening it again.";
  } finally {
    loading.value = false;
    input.value = "";
  }
};
</script>
