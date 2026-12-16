import { createApp } from "vue";
import { createPinia } from "pinia";
import PrimeVue from "primevue/config";
import WindTheme from "@/themes/wind";
import App from "./App.vue";

import "./themes/variables.css";
import "./themes/index.css";

const app = createApp(App);
app.use(createPinia());
app.use(PrimeVue, {
  unstyled: true,
  pt: WindTheme,
});

app.mount("#app");
