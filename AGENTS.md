# DME Map Finder: guía para agentes

SPA sin backend (Vue 3, Vite, Pinia, Nuxt UI 4, Tailwind 4). **El runtime y gestor de paquetes es bun, y sólo bun.** Abre el volcado de ROM (`.bin`) de una
centralita Bosch Motronic 1.x de BMW (motores M42/M43), localiza sus tablas de calibración
("mapas"), las clasifica (avance, inyección, ralentí, AFM, corte de RPM), las muestra y exporta una
definición XDF para TunerPro. Permite editar una copia en memoria y descargar una ROM nueva con checksum
actualizado; sólo reemplaza el original si el usuario lo elige en el diálogo de guardado.

Producción: <https://gfera.github.io/dme-map-finder/> (GitHub Pages).

## Qué leer según la tarea

| Tarea | Documento |
| --- | --- |
| Detección de mapas, checksums, fórmulas, valores de referencia | [docs/agents/formato-rom.md](docs/agents/formato-rom.md) |
| Flujo de datos, módulos, clasificación, UI, exportación XDF, tema | [docs/agents/arquitectura.md](docs/agents/arquitectura.md) |
| Pendientes, decisiones abiertas, actualizaciones descartadas | [docs/agents/mejoras.md](docs/agents/mejoras.md) |

## Comandos

| Acción | Comando |
| --- | --- |
| Instalar | `bun install` (lockfile `bun.lock`) |
| Desarrollo | `bun run dev` → <http://localhost:3000/dme-map-finder/> |
| Tests | `bun run test` |
| Tipos (`strict`) | `bun run lint` |
| ESLint + Prettier | `bun run lint:eslint` (0 errores, 0 warnings) |
| Build | `bun run build` (escribe `dist/`) |

- Los scripts usan `bun --bun`, así que Vite, Vitest y ESLint corren sobre el runtime de bun, no sobre Node.
- No uses npm, pnpm ni yarn ni crees sus lockfiles. `scripts/only-bun.ts` corta el `preinstall` y `packageManager` fija bun.
- El script de ESLint no puede llamarse `eslint`: bun lo ejecutaría a sí mismo en bucle.

## Mapa del repo

```
src/utils/          núcleo sin Vue: punteros, checksums, descriptores, conversiones, rev limiter, AFM, XDF
src/models/map.ts   EcuMap y MapAxis: decodifican y clasifican cada mapa
scripts/            only-bun.ts: guarda del preinstall
src/store/index.ts  store de Pinia: valida y carga la ROM, reparte los mapas en grupos
src/components/     UI
src/themes/index.css tema claro, estilos de la interfaz y Tailwind 4
tests/              Vitest; tests/fixtures/*.bin son las ROMs de ejemplo
checksum.txt        origen del algoritmo de checksum de 32K
```

## Invariantes que no se ven en el código

1. **`EcuMap.address` no identifica un mapa.** Los mapas `[AXIS] …` comparten `address` con su mapa
   padre. Usá `dataAddress` (única en las 5 ROMs; lo comprueba un test) como `key` o id.
2. **`dataAddress` es lo que TunerPro lee y escribe.** Un `EcuMap` creado con `fromValues` tiene que
   recibirlo siempre. Los mapas se crean sólo con `EcuMap.detect`, `fromAxis` o `fromValues`.
3. **Los datos van por columnas:** `rawValues[col * filas + fila]`. X es el primer eje de la ROM
   (casi siempre RPM) e Y el segundo (casi siempre carga).
4. **Los ejes son deltas:** `valor[i] = 256 − Σ raw[i..n−1]`, y después se convierte.
5. **Cada conversión está escrita dos veces** en `unit-converters.ts`: la función JS (pantalla) y la
   ecuación XDF. Un test las compara; cambiá las dos juntas. `xdfdelta` es la ecuación sin offset,
   para las tablas de ejes.
6. **Un mapa bien leído ocupa exactamente la distancia al siguiente puntero.** Es la señal de validez
   que usa la detección y la que comprueba `tests/maps.test.ts`.
7. **La selección compara por identidad.** `toggleMap` y `close` usan `===` e `indexOf` sobre el
   `item.map` que entrega el store. No pases copias ni `toRaw()`.
8. **El tema es claro explícitamente.** Nuxt UI usa `colorMode: false`; no activar modo oscuro sin revisar contraste de la grilla.
9. **Tailwind 4 se configura desde CSS y el plugin de Nuxt UI.** No hay `tailwind.config` ni plugin PostCSS heredado.

## Antes de dar por terminado un cambio

1. `bun run lint`, `bun run lint:eslint` y `bun run test` en verde.
2. Si cambiaste la detección y un número de `tests/rom.ts` se movió a propósito, actualizalo en el mismo
   cambio y explicá por qué. Si se movió sin querer, es una regresión.
3. Si tocaste la UI o el XDF, probalo en un navegador real. Con `tests/fixtures/bertone.bin`: 216 mapas,
   ECU `0261200987`, y `Ignition → Advance High (0x5743)` mide 12x7 con 12.75 en la primera celda. Un
   `POST` al abrir una segunda ROM es un bug.

## No hacer sin pedido explícito

- **Correr `deploy.sh`.** Hace `git push --force` a `gh-pages`. Las ROMs de ejemplo ya no están en
  `public/`, así que dejarían de publicarse.
- **Instalar PrimeVue 5.** Es comercial y exige una clave de licencia. La rama 4.x es MIT.
- **Editar `tests/fixtures/*.bin`.** Las pruebas dependen de sus bytes.
- **Regenerar `bun.lock` de paso**, como efecto lateral de otro cambio.

## Convenciones

- Código, textos de UI y commits en inglés; esta documentación en español.
- Componentes con `<script setup lang="ts">`. Alias `@/` → `src/`. `strict: true`.
- `.ts` con Prettier 2 vía ESLint (`bun run lint:eslint --fix`).
- Si resolvés un punto de `mejoras.md`, borralo de ahí.
