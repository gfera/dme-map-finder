# Arquitectura

## Flujo de datos

```
Aside.vue (FileUpload en modo custom-upload + auto)
  └─ store.loadFile({ name, buffer })
       ├─ valida el tamaño (32K o 64K) y que haya tabla de punteros; si no, `loadError`
       ├─ findPartNumber, getChecksum, calcChecksum8Bit     utils/map-base.ts
       ├─ getMapTablesAddress(bytes) → direcciones          utils/map-base.ts
       ├─ extractMaps(bytes, direcciones)                   utils/map-base.ts
       │    ├─ EcuMap.detect(dirección, bytes, espacio)     models/map.ts
       │    └─ si createAxisMaps: EcuMap.fromAxis por cada eje, antes que el mapa
       ├─ findRevLimiter(buffer)                            utils/rev-limiter.ts
       ├─ findAFMMaps(buffer, bytes)                        utils/afm.ts
       └─ reparte los mapas en mapGroups según su category

AsideList.vue ─ toggleMap ─→ store.openedMaps ─→ Main.vue ─→ Map.vue (tabla)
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

### Cómo se leen los ejes (`findAxes` en `models/map.ts`)

1. El eje X necesita entre 2 y 32 valores.
2. Si `span` coincide con el tamaño de un mapa de una dimensión (`2 + 2n`), es uno. Si coincide con el de
   dos (`4 + n + m + n·m`), es de dos. En ambos casos **no importa** que los descriptores sean conocidos.
3. Si no coincide (el último mapa, o un puntero inconsistente), el descriptor X tiene que ser conocido, y el Y
   sólo se acepta si es conocido y cabe en `span`.

Las dos dimensiones nunca coinciden a la vez: el tamaño de dos dimensiones siempre es mayor.

## Clasificación

`EcuMap.classify()` aplica la primera regla que se cumple:

| # | Condición | Resultado |
| --- | --- | --- |
| 1 | X ≥ 16 valores, sin Y, y no es una linealización de sensor | `Advance WOT` o `Fuel WOT` si encaja el rango; si no, `Unknown`. Exporta el eje |
| 2 | RPM × carga, X de 12 a 16, Y de 6 a 16, máximo crudo < 250 | `Advance` o `Fuel` si encaja el rango; si no, `Unknown`. `Low` si la carga mínima es < 3 ms, si no `High`. Exporta ambos ejes |
| 3 | X = CTS de 4 valores, crudos entre 60 y 150 | `Idle speed` |
| 4 | RPM × IAT con rango de AFR | `Fuel Enrichment vs IAT` |
| 5 | RPM × voltaje | `Ignition Dwell` |
| 6 | El nombre del descriptor contiene "linearization" o "constant" | categoría Sensors |
| – | Ninguna | `Unknown`, con nombre `12x7 RPM vs Load` o `4x1 Unknown 0x9d` |

Los rangos son −6 a 60 °BTDC para avance y 8 a 25 para AFR, con más de 2 valores. **El avance se
evalúa primero:** un mapa con todos los crudos entre 76 y 109 cumple los dos rangos y siempre sale como avance.

Los ejes heredan la categoría del mapa padre. Por eso el grupo "Map Axis" siempre queda vacío y el panel
lo oculta, pero en el XDF cada tabla de eje figura también en esa categoría.

## Estado

Un solo store, `useMainStore`.

- `loadedBin`, `maps` y `openedMaps` son `shallowRef`. Para que la UI se entere hay que reasignarlos, no mutarlos.
- `mapGroups` sale de `createMapGroups()`: cada store tiene los suyos. Es un `ref` profundo que se
  tipa con un cast, porque `ref()` desenvuelve `EcuMap` en un tipo al que le faltan los miembros privados.
- Si la carga falla, la ROM anterior sigue cargada y `loadError` dice por qué.

## UI

- `Aside.vue`: carga del archivo, datos de la ROM, botón de XDF y acordeón de grupos (sólo los que tienen
  mapas). El `input[type=file]` existe siempre; el botón dice "Open Rom" aunque haya una ROM cargada.
- `Map.vue`: hacer clic en cualquier celda alterna toda la tabla entre valores convertidos y crudos.
  `rows`, `cols` y `size` son `computed`: Vue reutiliza el componente cuando cambia el mapa.
- `useResizer.ts`: ancho del panel lateral, arrastrando el borde derecho. El máximo lo pone `max-w-xl`.
- `main.ts` ya no filtra avisos de Vue: si un componente no está importado, aparece en la consola.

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

- PrimeVue 3 en modo `unstyled`, con clases de Tailwind provistas por `themes/wind` (`pt` en `main.ts`).
  `themes/wind/index.js` sólo importa los componentes que se usan: Accordion, Button, FileUpload, Message,
  Ripple, ScrollPanel y Toolbar. Si empezás a usar otro, agregalo ahí y en esa carpeta.
- Tailwind 2.2.19 con JIT. Lee `purge`; `content` es de la v3. `postcss.config.cjs` le indica el archivo
  de configuración, que es `.cjs`.
- `primary-*` y `surface-*` salen de las variables de `themes/variables.css`.

## Build y despliegue

- `base: "/dme-map-finder"` en `vite.config.mts`: las rutas sólo funcionan bajo ese prefijo.
- Los archivos de configuración son `.mts` y `.cjs`, porque `package.json` no declara `"type": "module"`.
- `deploy.sh` compila, commitea dentro de `dist/` y hace `push --force` a `gh-pages`. `dist/` tiene su
  propio `.git`, ajeno a este repo.
