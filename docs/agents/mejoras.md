# Pendientes

Estado al 2026-12-16. Lo anterior (bugs de carga, claves duplicadas, rev limiter en `0x0000`, ROMs de 64K,
detección de mapas, XDF sin DOM, tests, paquetes) ya está aplicado. Queda esto.

## Decisiones abiertas

Necesitan a alguien que conozca la ECU o tenga TunerPro a mano.

- **Conversión de temperatura de refrigerante y de masa de aire.** Antes, pantalla y XDF discrepaban
  (`X·0.65 − 33.5` contra `− 32.5`, y `X·0.2` contra `X·.02`). Se unificaron en lo que mostraba la
  pantalla, sin verificarlo contra un sensor. Si es otra, se corrige en un solo lugar:
  `utils/unit-converters.ts`.
- **XDF en TunerPro.** Nadie lo probó. Hay que confirmar que abre, que las ecuaciones de los ejes dan los
  valores correctos y qué hace con `min` y `max`.
- **Descriptores.** Faltan identificar `0xA3`, `0x32`, `0x33` y `0x35`; `0x5A`, `0x9D`, `0x9F` y `0xA4` ya se
  entienden pero no se agregaron a la lista. Ver [formato-rom.md](formato-rom.md#descriptores).
- **Escala de TPS.** `X·0.0433546` llega a 11 V, imposible en un ADC de 5 V. RAM `30` es la mariposa menos el
  tope aprendido, no un voltaje directo.
- **Habilitar el rev limiter de 64K.** Escala y bit selector ya están resueltos (ver
  [investigación semántica](investigacion-semantica.md#bits-de-estado-y-roles-tercera-investigación)).
  Mostrarlo cambia el total de la 661 y un test que hoy exige que no aparezca.
- **Un mapa con un solo valor en X.** Se descarta, porque el modelo usa "un valor" para "no hay eje".

## Investigación pendiente

- **Confirmar semántica por consumidores del firmware.** Las referencias de código ahora localizan la
  tabla de punteros y AFM; los nombres, unidades y limitadores todavía tienen reglas heurísticas.
  Seguir llamadas y usos del resultado antes de afirmar qué representa cada tabla. La ambigüedad
  entre avance y AFR ya queda como Unknown con valores crudos.
  La [investigación del 2026-12-17](investigacion-semantica.md) agrega resolución de selectores,
  una ruta de corrección CTS × IAT y los próximos consumidores a verificar. La segunda investigación
  recupera codificación/listas en las cinco muestras; la tercera, los bits de estado y el rol de los
  consumidores. Quedan sin rol las listas que 070 y 982 leen desde la ROM interna de la CPU (25 y 26
  mapas activos), y varios consumidores que no se entendieron. No darles nombre por la forma.
- **Otros layouts de firmware.** El detector exige las firmas de las cinco ROMs documentadas y todos
  sus mapas estructuralmente válidos. Para ampliar soporte, agregar muestras y evidencia de sus
  rutinas de acceso, no aflojar los controles para aceptar una dirección parecida.

## Actualizaciones descartadas

Se probaron en una copia y no se aplicaron. Todo lo demás está en la última versión (2026-12-15).

| Paquete | Por qué no |
| --- | --- |
| **TypeScript 6 / 7** | TS 7 rompe `vue-tsc` (`ERR_PACKAGE_PATH_NOT_EXPORTED`). TS 6 funciona con el `tsconfig` actual, pero `vue-tsc` y los demás paquetes no lo requieren |
| **PrimeVue 5** | Licencia comercial, gratuita para individuos, con una clave que se renueva cada año |
| **ESLint 10, Prettier 3** | ESLint 10 exige `eslint.config.js`, y los plugins actuales (`@typescript-eslint` 5, `@vue/eslint-config-typescript` 11) no lo soportan |

La UI ahora usa Nuxt UI 4 y Tailwind 4 con tema claro explícito. PrimeVue y el tema Wind se retiraron.

La auditoría previa a la migración de UI daba 1 aviso moderado (`glob`, de herramientas de desarrollo).
Ese resultado no representa las nuevas dependencias.
