# Pendientes

Estado al 2026-12-15. Lo anterior (bugs de carga, claves duplicadas, rev limiter en `0x0000`, ROMs de 64K,
detección de mapas, XDF sin DOM, tests, paquetes) ya está aplicado. Queda esto.

## Decisiones abiertas

Necesitan a alguien que conozca la ECU o tenga TunerPro a mano.

- **Conversión de temperatura de refrigerante y de masa de aire.** Antes, pantalla y XDF discrepaban
  (`X·0.65 − 33.5` contra `− 32.5`, y `X·0.2` contra `X·.02`). Se unificaron en lo que mostraba la
  pantalla, sin verificarlo contra un sensor. Si es otra, se corrige en un solo lugar:
  `utils/unit-converters.ts`.
- **XDF en TunerPro.** Nadie lo probó. Hay que confirmar que abre, que las ecuaciones de los ejes dan los
  valores correctos y qué hace con `min` y `max`.
- **Descriptores sin identificar** (`0x9D`, `0x5A`, `0x9F`, `0xA3`, `0xA4`, `0x32`, `0x33`, `0x35`): ver
  [formato-rom.md](formato-rom.md#descriptores). Los mapas ya se detectan; faltan nombre y conversión.
- **Rev limiter de la ROM de 64K.** No se detecta. Ver [formato-rom.md](formato-rom.md#corte-de-rpm).
- **Un mapa con un solo valor en X.** Se descarta, porque el modelo usa "un valor" para "no hay eje".

## Mejoras posibles

- **Orden de la clasificación.** Un mapa cuyos crudos entran en los rangos de avance y de AFR sale siempre como
  avance.
- **Aviso cuando el checksum guardado no coincide** con el calculado (hoy se muestran los dos).
- **Los ejes de las tablas `[AXIS]`** no tienen unidad en la pantalla (`xAxis` aparece vacío).
- `tailwind.config.cjs` mantiene `mode: "jit"` de la v2, que cambia en la v3.

## Actualizaciones descartadas

Se probaron en una copia y no se aplicaron. Todo lo demás está en la última versión (2026-12-15).

| Paquete | Por qué no |
| --- | --- |
| **Tailwind 3.4 / 4.3** | Compila, pero con el sistema en modo oscuro se activa `dark:`: la mitad de las columnas de `Map.vue` queda ilegible. Además hay diferencias de espaciado y el CSS casi se duplica. Hay que decidir `darkMode` y revisar el estilo |
| **TypeScript 6 / 7** | TS 7 rompe `vue-tsc` (`ERR_PACKAGE_PATH_NOT_EXPORTED`). TS 6 funciona con el `tsconfig` actual, pero `vue-tsc` y los demás paquetes no lo requieren |
| **PrimeVue 4.5** (MIT) | Compila, pero falla en runtime hasta cambiar `:active-index="0"` por un array en `Aside.vue`, y el acordeón y el botón de archivo salen desalineados: hay que portar el tema |
| **PrimeVue 5** | Licencia comercial, gratuita para individuos, con una clave que se renueva cada año |
| **ESLint 10, Prettier 3** | ESLint 10 exige `eslint.config.js`, y los plugins actuales (`@typescript-eslint` 5, `@vue/eslint-config-typescript` 11) no lo soportan |

Como la app usa seis componentes de PrimeVue, reemplazarlos por componentes propios es una alternativa real
a migrar de versión.

La auditoría (`bun audit`) da 1 aviso moderado (`glob`, de herramientas de desarrollo). Eran 125.
