<template>
  <section
    v-if="store.workingAfmCurve"
    class="afm-plot"
    aria-label="Combined AFM curve"
  >
    <div class="comparison-bar">
      <strong>Relative airflow · 256 samples</strong>
      <span>Working ROM</span>
      <span
        v-if="store.reference?.afmCurve"
        class="afm-reference"
      >{{ store.reference.name }}</span>
      <span v-else-if="store.reference">No AFM curve detected in the reference ROM</span>
    </div>
    <LinePlot
      label="AFM combined transfer curve, relative airflow by ADC code"
      axis-label="ADC code"
      :x="adc"
      :values="store.workingAfmCurve"
      :reference="store.reference?.afmCurve"
      sample-control
    />
  </section>
</template>

<script setup lang="ts">
import { useMainStore } from "@/store";
import LinePlot from "./LinePlot.vue";
const store = useMainStore();
const adc = Array.from({ length: 256 }, (_, code) => code);
</script>

<style scoped>
.afm-plot { background: white; border: 1px solid #dfe6eb; }
.comparison-bar { margin: 0; border: 0; border-radius: 0; background: #f3f8fa; }
.afm-reference { color: #984006; }
.afm-reference::before { content: ""; display: inline-block; width: 18px; border-top: 2px dashed #bc580f; margin: 0 5px 3px 0; }
</style>
