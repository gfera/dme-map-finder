# Arquitectura

## Flujo de datos

```
Header.vue (input de archivo local)
  └─ store.loadFile({ name, buffer })
       ├─ valida el tamaño (32K o 64K) y que haya tabla de punteros; si no, `loadError`
       ├─ findPartNumber, getChecksum, calcChecksum8Bit     utils/map-base.ts
       ├─ getMapTablesAddress(bytes) → direcciones          utils/map-base.ts
       ├─ extractMaps(bytes, direcciones)                   utils/map-base.ts
       │    ├─ EcuMap.detect(dirección, bytes, espacio)     models/map.ts
       │    └─ si createAxisMaps: EcuMap.fromAxis por cada eje, antes que el mapa
       ├─ findRevLimiter(buffer)                            utils/rev-limiter.ts
       ├─ findAFMMaps(buffer)                        utils/afm.ts
       └─ reparte los mapas en mapGroups según su category

Aside.vue ─ select ─→ Main.vue ─ toggleMap ─→ store.openedMaps ─→ Map.vue (tabla activa)
xdf/Main.vue ─→ buildXdf(maps, groups, romSize) ─→ texto XML ─→ downloadFile
```

`utils/` y `models/` no dependen de Vue, así que se ejecutan y prueban sin navegador.

## EcuMap

El constructor es privado. Hay tres fábricas:

| Fábrica | Para qué |
| --- | --- |
| `EcuMap.detect(address, bytes, span)` | Mapa de la tabla de punteros: lee los ejes, los datos y clasifica. `span` es la distancia al siguiente puntero (`Infinity` en el último) |
| `EcuMap.fromAxis(address, axis)` | Tabla que edita un eje de otro mapa: 1 fila, `axis.count` columnas, etiquetas 1…n |
| `EcuMap.fromValues({…})` | Datos que no están en la tabla de punteros: rev limiter y AFM |

`detect` devuelve un mapa con `isValid === false` si no encuentra una estructura creíble. `MapAxis.none()`
(dirección −1, un valor, sin descriptor) representa "no hay eje Y".

### Cómo se leen los ejes (`readMapLayout` en `utils/map-structure.ts`)

La búsqueda de tabla y `EcuMap.detect` comparten el mismo validador. Comprueba direcciones, datos
completos, ejes de 2–32 valores y suma de deltas entre 1 y 256 (permite deltas cero internos).

1. Un `span` finito exige encaje exacto de una dimensión (`2 + 2n`) o dos (`4 + n + m + n·m`),
   sin exigir descriptores conocidos. Cualquier otro tamaño se rechaza.
2. Sólo con `Infinity` se permite la heurística terminal de descriptores conocidos y datos completos.
3. `structureEvidence` registra `exact-span` o `terminal-descriptors`. No certifica el significado.

`findPointerTables` obtiene candidatos de las instrucciones que cargan su dirección y valida todos
los destinos. `getMapTablesAddress` sólo acepta una tabla inequívoca. Ver las firmas y límites de
soporte en [formato-rom.md](formato-rom.md#tabla-de-punteros).

## Clasificación

`EcuMap.classify()` aplica la primera regla que se cumple:

| # | Condición | Resultado |
| --- | --- | --- |
| 1 | X = RPM de ≥ 16 valores, sin Y | `Advance WOT` o `Fuel WOT` si encaja el rango; si no, `Unknown`. Exporta el eje |
| 2 | RPM × carga, X de 12 a 16, Y de 6 a 16, máximo crudo < 250 | `Advance` o `Fuel` si encaja el rango; si no, `Unknown`. `Low` si la carga mínima es < 3 ms, si no `High`. Exporta ambos ejes |
| 3 | X = CTS de 4 valores, sin Y, crudos entre 60 y 150 | `Idle speed` |
| 4 | RPM × IAT con rango exclusivo de AFR | `Fuel Enrichment vs IAT`; si también encaja avance, Unknown crudo y ambiguo |
| 5 | RPM × voltaje | `Ignition Dwell` |
| 6 | El nombre del descriptor contiene "linearization" o "constant" | categoría Sensors |
| – | Ninguna | `Unknown`, con nombre `12x7 RPM vs Load` o `4x1 Unknown 0x9d` |

Los rangos son −6 a 60 °BTDC para avance y 8 a 25 para AFR, con más de 2 valores. Si un candidato WOT o RPM × carga cumple ambos rangos, conserva nombre estructural, categoría
Unknown y conversión cruda; `classificationAmbiguous` es `true`. No se elige avance por orden.
La forma y un rango exclusivo siguen siendo heurísticos: no prueban la función del mapa.

`scripts/analyze-rom.ts` permite auditar referencias y evidencia sin UI. Los mapas derivados de ejes
y los creados con `fromValues` no reciben evidencia de estructura de punteros (`structureEvidence = null`).

Los ejes heredan la categoría del mapa padre. Por eso el grupo "Map Axis" siempre queda vacío y el panel
lo oculta, pero en el XDF cada tabla de eje figura también en esa categoría.

## Interpretación y edición local

`utils/map-info.ts` distingue estructura válida, hipótesis semántica y evidencia estática de firmware.
Expone propósito, condiciones conocidas/desconocidas, unidades y entradas de temperatura; no usa
porcentajes de confianza inventados. `map-roles.ts` nombra cada mapa según el código
que usa su valor: firmas de instrucciones alrededor del `LCALL`, con comodines en las direcciones, válidas
para las cinco ROMs. Corre dentro de `attachMapUsage`, después de conocer los sitios de lectura, y pisa el
nombre, la categoría y la conversión que `classify` adivinó por rango. Si los consumidores de un mapa no
se reconocen o no coinciden, queda la heurística. No cambia conteos. `ignitionConverter` elige el cero del
avance de la ROM y se aplica en `extractMaps`, aunque el análisis de uso falle.

`utils/rom-editor.ts` planifica cambios sólo dentro de datos/ejes detectados. Para valores convertidos
busca el byte representable más cercano (prefiere el byte actual en empates); no evalúa fórmulas XDF.
Un breakpoint se reconstruye desde deltas, se modifica y se vuelve a codificar. Un cambio interior
puede afectar dos bytes; se conserva el orden y la suma válida. Los bytes crudos deben ser enteros
0–255. Se revalidan la tabla de punteros y los limitadores en cada edición.
Las tres tablas AFM admiten cambios intermedios en memoria. Si la curva deja de ser válida,
se indica el problema y se bloquea el guardado hasta corregirlo. Al exportar se exige que
el detector vuelva a identificar el mismo bloque AFM único.

El store conserva el original y una copia de trabajo. `previewEdit`/`applyEdit`, `undo`, `redo` y
`resetEdits` mantienen transacciones de bytes. `refresh` actualiza valores a través de los objetos
reactivos originales de `mapGroups`, preservando identidad de selección y clasificación durante la
sesión (no se reclasifica una tabla al mover sus valores fuera de la heurística inicial).
`exportRom` produce un ArrayBuffer nuevo, limita diferencias a datos/ejes y escribe checksum big-endian.
Una carga fallida conserva también las ediciones; una carga exitosa reinicia historia y pestañas.

`Map.vue` muestra interpretación y permite editar celdas/breakpoints con previsualización.
La vista LOW + HIGH de `utils/combined-map.ts` une por lista, llamada y rol, con un caso
específico para las firmas y la codificación revisadas de la [173/705](low-high.md).
La biblioteca ofrece accesos a los pares de la codificación almacenada. Cada pestaña física
puede activar la vista de su propio par, incluso en otras variantes. Solo se combinan ejes
RPM idénticos y cargas crecientes con un extremo común, comparados en crudo.
Los destinos de cada celda conservan mapa e índice físicos. El store valida y registra como
una sola transacción los dos destinos de las celdas compartidas iguales y de los breakpoints
comunes. Si los bytes difieren, se muestran dos botones independientes. Los deltas crudos se
editan desde la tabla individual. Si los ejes dejan de coincidir, desaparece la opción.
No se agregan mapas virtuales al inventario ni a la exportación XDF.

`RomEdits.vue` reúne los datos de la ROM, checksum, diferencias, historial y guardado. El contador
de bytes modificados despliega la lista de cambios. `Header.vue` pide descartar explícitamente
las ediciones antes de abrir otra ROM; `beforeunload` protege la sesión con cambios. Guardar no
borra la historia ni cambia el archivo base de comparación. Se usa `showSaveFilePicker` si existe; si
no, se pide el nombre y se descarga. El diálogo nativo puede vaciar el archivo elegido antes de
devolverlo, así que no se puede rechazar una elección después: hay que escribirla.

### Comparación local

`loadReference` usa el mismo análisis que `loadFile`, sin tocar la ROM de trabajo ni el historial.
`utils/rom-comparison.ts` busca candidatas por nombre, categoría, descriptores y
ecuaciones. Si coinciden ECU, tamaño y lista de punteros, elige la misma `dataAddress` entre
las candidatas. Entre layouts distintos sólo asigna automáticamente coincidencias únicas en ambas
ROMs con categoría conocida, dando prioridad a las de igual tamaño. El usuario puede seleccionar
una candidata por dirección. La coincidencia
estructural no demuestra que dos calibraciones sean intercambiables.

`comparisons` compara los bytes actuales y los deltas de cada tabla física con la referencia.
Los conteos incluyen tablas de ejes, por lo que un cambio puede afectar varias tablas.
Si difieren los ejes, la grilla compara por posición. Las tablas con dimensiones distintas
se comparan sólo en los gráficos. La copia de una celda usa el
editor con previsualización. La de una tabla exige incluir los ejes si difieren y valida el
conjunto en una transacción. La vista LOW + HIGH remite a cada tabla física para copiar.
Abrir otra ROM principal con éxito descarta la referencia. Retirarla deja intactas las copias.

`firmware-usage.ts` / `i8051.ts` recuperan caminos de selectores compatibles con codificación
almacenada y alternativas de otras listas; `map-usage.ts` conecta el resultado al store sin filtrar
mapas. Si falla el análisis opcional, la carga y edición siguen disponibles. `map-runtime.ts` agrega
condiciones locales de ramas Bertone sólo con firmas de código revisadas. No es emulación ni prueba
formal de mapas sin uso. Ver límites y ejemplos en [investigacion-semantica.md](investigacion-semantica.md#selección-de-mapas-y-codificación-segunda-investigación-2026-12-17).
La UI distingue la confianza en el propósito de la evidencia de selección, muestra referencias y
permite navegar a alternativas usando el `AsideMap` original. Los metadatos se incluyen también en XDF.

## Estado

Un solo store, `useMainStore`.

- `loadedBin`, `maps` y `openedMaps` son `shallowRef`. Para que la UI se entere hay que reasignarlos, no mutarlos.
- `mapGroups` sale de `createMapGroups()`: cada store tiene los suyos. Es un `ref` profundo que se
  tipa con un cast, porque `ref()` desenvuelve `EcuMap` en un tipo al que le faltan los miembros privados.
- Si la carga falla, la ROM anterior sigue cargada y `loadError` dice por qué.

## UI

- `Header.vue`: identidad de la app, input local de ROM y exportación XDF. Lee con `File.arrayBuffer()`;
  no sube archivos. Reinicia el input para poder abrir el mismo archivo otra vez. Muestra errores de lectura y validación.
- `Aside.vue`: búsqueda por nombre/dirección y filtro por categoría. Emite el `AsideMap` original del store.
  Ambos filtros se reinician al cargar otra ROM.
- `Main.vue`: biblioteca ocultable y pestañas cerrables. Guarda sólo la dirección activa;
  abrir un mapa ya abierto enfoca su pestaña. Cerrar busca el objeto original por identidad.
  Cada pestaña ofrece `UContextMenu`: cerrar todas, a la derecha o a la izquierda según el orden visual.
  `store.closeTabs` conserva los objetos originales, sincroniza `item.opened` y no afecta ediciones.
  Si desaparece la pestaña activa, se muestra la primera que queda. Los lados vacíos se deshabilitan.
- `Map.vue`: tabla por columnas, encabezados fijos, heatmap opcional y botones Converted/Raw explícitos.
  Los ejes siempre muestran valores convertidos. Las etiquetas de pantalla completan metadatos heredados
  de ignition (°BTDC), RPM (rpm) y AFR, sin cambiar las ecuaciones ni los metadatos XDF.
- `MapChart.vue`: curvas SVG 2D por fila y superficie 3D giratoria para dos ejes. Conserva las dos
  filas del límite LOW/HIGH. `map-interpolation.ts` alinea las curvas y superficies dentro
  del dominio compartido mediante interpolación lineal o bilineal.
- `AfmChart.vue` toma el bloque detectado en cada ROM y muestra 256 muestras en la misma escala
  relativa. La curva de trabajo se recalcula con cada edición.
- En pantallas de hasta 700px la biblioteca se apila sobre el inspector; la tabla conserva scroll horizontal.

## Exportación XDF

`utils/xdf.ts` es una función pura, `buildXdf({ maps, groups, romSize })`, que devuelve el texto. No usa
el DOM. `downloadFile` lo ofrece con un `Blob`.

- Los tags salen en mayúscula (`<XDFTABLE>`) o en minúscula (`<title>`, `<units>`…) como los escribe TunerPro.
- El archivo es ASCII: lo que no lo es sale como referencia numérica (`&#955;`). Cualquier nombre se escapa.
- `mmedtypeflags="0x04"` indica orden por columnas. `mmedrowcount` es la cantidad de Y y `mmedcolcount`
  la de X.
- Las categorías se numeran desde 0 en `CATEGORY index` y desde 1 en `CATEGORYMEM category`.
- Las tablas de ejes llevan una ecuación por celda: `CELL(ROW();COL()+1;FALSE)-X*40` convierte los deltas
  en valores absolutos. Usa `xdfdelta`, la conversión sin offset.
- `min` y `max` son lo que el byte puede representar con la conversión de la tabla (p. ej. 0–10200 rpm,
  0–255 sin conversión). No son el rango de los datos actuales.

**Nunca se probó en TunerPro.** `bun run test` comprueba que el XML sea válido y coherente, no que TunerPro
lo acepte.

## Estilos

- Nuxt UI 4 con plugins de Vite y Vue; componentes importados explícitamente desde `@nuxt/ui/components`.
- `router`, `autoImport`, `components` y `colorMode` desactivados. No requiere Nuxt ni vue-router.
- Tailwind 4 y Nuxt UI se importan en `src/themes/index.css`, junto al tema claro y estilos de la grilla.
- `experimental.componentDetection` genera estilos sólo para componentes usados. Reiniciar Vite al incorporar otros.
- Colores teal/slate en el plugin. No hay tema Wind ni configuraciones Tailwind/PostCSS heredadas.
- Los aliases `#build/ui` del tsconfig apuntan al tema generado en `node_modules/.nuxt-ui`.

## Build y despliegue

- `base: "/dme-map-finder"` en `vite.config.mts`: las rutas sólo funcionan bajo ese prefijo.
- Los archivos de configuración son `.mts` y `.cjs`, porque `package.json` no declara `"type": "module"`.
- `deploy.sh` compila, commitea dentro de `dist/` y hace `push --force` a `gh-pages`. `dist/` tiene su
  propio `.git`, ajeno a este repo.

## Migración de UI (2026-12-16)

La sustitución de PrimeVue/Tailwind 2 no cambia `store`, `models` ni `utils`. Se preservan las ROMs,
los valores y el exportador. `bun.lock` cambia intencionalmente con las dependencias de UI.
Para revertir, restaurar juntos componentes, estilos, configuración, package.json y bun.lock desde
la revisión previa, y ejecutar `bun install --frozen-lockfile`. No hay datos persistentes que migrar.
