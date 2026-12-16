<template>
  <aside
    ref="asideRef"
    class="relative w-full max-w-xl flex-shrink-0 h-full shadow-2xl text-left flex flex-col bg-white dark:bg-gray-700 select-none"
    style="width: auto"
  >
    <div class="p-4 flex-shrink">
      <FileUpload
        mode="basic"
        custom-upload
        auto
        :max-file-size="1000000"
        choose-label="Open Rom"
        @uploader="fileSelect"
      />
      <p
        v-if="loadError"
        class="mt-2 text-sm text-red-600"
        role="alert"
      >
        {{ loadError }}
      </p>

      <template v-if="loadedBin">
        <h3><b>File:</b> {{ fileName }}</h3>
        <h3><b>Potential maps found:</b> {{ maps.length }}</h3>
        <h3><b>ECU:</b> {{ ecuNumber || "unknown" }}</h3>
        <h3><b>Checksum:</b> {{ checksumNew }}</h3>
        <h3><b>Current Checksum:</b> {{ checksumCurrent }}</h3>
        <XDF />
      </template>
    </div>
    <h3 class="px-4 mb-0">
      <b>Maps</b>
    </h3>

    <ScrollPanel class="flex-grow w-full overflow-hidden">
      <Accordion
        :active-index="0"
        multiple
        class="overflow-hidden"
      >
        <AccordionTab
          v-for="group in groups"
          :key="group.name"
          :header="group.name"
        >
          <AsideList :group="group" />
        </AccordionTab>
      </Accordion>
    </ScrollPanel>
    <div
      ref="resizeHandler"
      class="absolute top-0 -right-1 w-2 h-full hover:bg-gray-400 z-10"
      style="cursor: col-resize; touch-action: none"
    />
  </aside>
</template>
<script lang="ts" setup>
import { computed, ref } from "vue";

import { useMainStore } from "../store";

import AsideList from "./AsideList.vue";
import XDF from "@/components/xdf/Main.vue";
import Accordion from "primevue/accordion";
import AccordionTab from "primevue/accordiontab";
import FileUpload, { FileUploadUploaderEvent } from "primevue/fileupload";
import { useResizer } from "@/composables/useResizer";
import ScrollPanel from "primevue/scrollpanel";

// Aside size
const asideRef = ref<HTMLElement>();
const resizeHandler = ref<HTMLElement>();
useResizer(asideRef, resizeHandler);

const store = useMainStore();

// File opening
const fileSelect = (event: FileUploadUploaderEvent) => {
  const file = [event.files].flat()[0];
  if (!file) return;
  file.arrayBuffer().then((buffer) => {
    store.loadFile({ name: file.name, buffer });
  });
};

// BIN data
const loadedBin = computed(() => store.loadedBin);
const loadError = computed(() => store.loadError);
const fileName = computed(() => store.fileName);
const ecuNumber = computed(() => store.ecuNumber);
const checksumCurrent = computed(() => store.checksumCurrent);
const checksumNew = computed(() => store.checksumNew);

// Maps
const maps = computed(() => store.maps);
// Groups without maps would be empty accordion tabs.
const groups = computed(() => store.mapGroups.filter((g) => g.items.length > 0));
</script>
