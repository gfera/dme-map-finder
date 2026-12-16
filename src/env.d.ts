/// <reference types="vite/client" />

declare module "*.vue" {
  import { DefineComponent } from "vue";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/ban-types
  const component: DefineComponent<{}, {}, any>;
  export default component;
}

// The PrimeVue pass-through theme is plain JavaScript.
declare module "@/themes/wind" {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const theme: any;
  export default theme;
}
