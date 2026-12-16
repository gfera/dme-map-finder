<template>
  <UButton
    :disabled="!store.loadedBin"
    @click="generateXDF"
  >
    Export XDF <span aria-hidden="true">↗</span>
  </UButton>
</template>
<script setup lang="ts">
import UButton from "@nuxt/ui/components/Button.vue";
import { useMainStore } from "@/store";
import { buildXdf } from "@/utils/xdf";
import { downloadFile } from "@/utils/download";
const store = useMainStore();
const generateXDF = () => {
  const bin = store.loadedBin;
  if (!bin) return;
  const xdf = buildXdf({
    maps: store.maps,
    groups: store.mapGroups,
    romSize: bin.buffer.byteLength,
  });
  downloadFile(`${bin.name}.xdf`, xdf, "application/xml");
};
</script>
