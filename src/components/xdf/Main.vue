<template>
  <Button
    v-if="maps.length > 0"
    class="mt-4 w-full"
    @click="generateXDF"
  >
    Download XDF
  </Button>
</template>
<script setup lang="ts">
import { computed } from "vue";
import Button from "primevue/button";
import { useMainStore } from "@/store";
import { buildXdf } from "@/utils/xdf";
import { downloadFile } from "@/utils/download";

const store = useMainStore();
const maps = computed(() => store.maps);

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
