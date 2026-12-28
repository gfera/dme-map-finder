# Unión de mapas LOW y HIGH

**Es viable automatizar una vista conjunta y detectar conflictos.** La ROM de HakenTT
también muestra cómo hacer que la ECU consulte una sola tabla por función. Convertir una
ROM de fábrica a ese formato requiere revisar la distribución de memoria y las variantes
de cada firmware.

## Evidencia en las dos 173

Se compararon `stock173.bin` y `BMW173Hakentt_bigger_mapsv11.bin`, de 32 KiB, ECU
`0261200173`, software `1267355705`. Las direcciones están en hexadecimal y son offsets
del archivo. [TunerPro](https://www.tunerpro.net/definitions.html) publica la definición
`BMW173HakenTTBiggerMapsV11.xdf` para un binario especial. [DmcL describió una técnica
similar](https://tunerpro.net/forum/viewtopic.php?p=13678). Las direcciones y diferencias
siguientes salen de los binarios aportados.

Los 3138 bytes distintos se distribuyen entre la firma de Haken TT en la zona de relleno
(24 bytes), dos constantes en `42DD` y `4309`, la tabla de punteros (104 bytes) y la zona
de mapas (3008 bytes). Las rutinas de selección y sus listas permanecen idénticas.

La tabla `4860–4A1D` contiene 223 punteros big-endian. Cambiaron 61 y los destinos únicos
pasaron de 218 a 160. HakenTT reutilizó el espacio de varias calibraciones, escribió
tablas nuevas y apuntó múltiples entradas a la misma cabecera. El código sigue decidiendo
entre LOW y HIGH, pero termina leyendo la misma tabla en ambos casos.

| Función en HakenTT | Entradas de puntero (paso de 2) | Cabecera | Datos | Dimensiones | Bytes con ejes |
| --- | --- | --- | --- | --- | --- |
| Inyección, carga parcial | `4904–490E` y también `4896` | `5260` | `5284` | 16×16 | 292 |
| Avance, carga parcial | `4992–499E` | `5969` | `598D` | 16×16 | 292 |
| Curva de inyección por RPM | `4898`, `48BC`, `48E4`, `48FE` | `5150` | `5172` | 32×1 | 66 |
| Curva de avance por RPM | `494C`, `494E`, `4964`, `4978`, `4988` | `5AA0` | `5AC2` | 32×1 | 66 |

Las curvas de 32 puntos incluyen accesos de plena carga. También se redirigieron otros
usos. Por ejemplo, `4896` antes apuntaba a una tabla 6×3 y `494C` a una curva 8×1.
Conviene excluir estos cambios de una herramienta que solo una carga parcial.

Las dos matrices de HakenTT tienen ejes de RPM diferentes entre sí, ambos de 600 a 6520 rpm.
Comparten 16 cargas de 0,8 a 7,8 ms según la conversión actual del proyecto. La calibración
de fábrica seleccionada llega a 9,5 ms y el cruce de 6,5 ms desaparece en la nueva grilla.
Los valores también cambiaron. Por ejemplo, en inyección a 600 rpm la columna original
tiene como máximo 115 crudo y la nueva llega a 128. Se desconoce cómo se calibraron
esas celdas. Copiar o interpolar los originales no reproduce la preparación.

## Selección de fábrica con la codificación almacenada

El lector en `7B16` recupera `C8/5E` de `1F54`. El trazador genérico devuelve `null` en
esta 173. Las siguientes rutas se revisaron a mano y el script las aplica exclusivamente
al SHA-256 de la muestra. Se usa la convención de las otras ROM de la familia,
`puntero = base + (selector & FE)`. El bit 0 indica tabla bidimensional.

| Función | Base y lista | Slot HIGH → puntero → cabecera → datos | Slot LOW → puntero → cabecera → datos |
| --- | --- | --- | --- |
| Inyección | `4870`, `4174` | 0 → `4904` → `5144` → `515E` | 1 → `4906` → `51BE` → `51DA` |
| Avance | `4940`, `4200` | 0 → `4992` → `5969` → `5983` | 2 → `4998` → `5AF9` → `5B15` |

- Inyección pasa por `7879` y `791B`. En `3758` compara la carga RAM `40` con el byte
  de `4427` y llama al lector en `3763`. Los selectores son `95/97`.
- Avance pasa por `776F` y `77AF`. En `33C9` compara con `44AB + 0D` y llega al lector
  en `33F9`. Los selectores son `53/59`, con un slot intermedio deshabilitado.
- Ambos umbrales son `82` (130 crudo). En estas ramas se usa LOW hasta el umbral
  inclusive y HIGH por encima. Es evidencia estática. La rutina interna de la CPU
  en `0400` no está en el volcado. Falta verificar ejecución, interpolación y redondeo.
- Otras listas también leen `4906`, `4992` y `4998`. Emparejar por proximidad da un
  resultado engañoso. El LOW de avance contiguo a `5969` es `59E3` y coincide en el
  borde, pero la lista `4200` selecciona `5AF9`.

En cada par hay 16 RPM comunes, 8 cargas LOW y 6 HIGH. Unificar la carga compartida
da 16×13 (241 bytes). En inyección coinciden las 16 celdas del borde. En avance difieren
dos, y promediarlas alteraría la calibración y la interpolación vecina.

| RPM | LOW crudo | HIGH crudo | Diferencia según la escala del proyecto |
| --- | --- | --- | --- |
| 2000 | 57 | 60 | 2,25° |
| 2520 | 63 | 66 | 2,25° |

## Prueba reproducible de solo lectura

Desde la raíz, con las dos rutas locales correspondientes, ejecutar

```sh
bun scripts/audit-low-high.ts /ruta/stock173.bin /ruta/BMW173Hakentt_bigger_mapsv11.bin tests/fixtures/*.bin
```

Los dos archivos externos se identifican por SHA-256. Para las demás ROM se buscan
candidatos HIGH/LOW por rol, lista compatible con la codificación, llamada común y slots.
Un resultado vacío indica falta de evidencia. El script verifica RPM idénticas,
ejes estrictamente crecientes y un extremo común. Si el borde coincide byte a byte,
construye una tabla aislada por columnas, descarta el último delta de LOW y conserva
los de HIGH. La vuelve a leer con `EcuMap.detect` y exige recuperar ambos ejes y cada
byte de las dos matrices. Esto comprueba conservación de muestras, no equivalencia en ECU.

| ROM | Inyección | Avance | Carga compartida en ms, inyección / avance |
| --- | --- | --- | --- |
| 173 stock | 16×13 | 2 conflictos | 6,5 / 6,5 |
| 175 | 12×12 | 12×12 | 3,4 / 3,4 |
| Bertone 987 | 12×12 | 12×12 | 3,6 / 4 |
| 070 | 12×12 | 12×12 | 5 / 5 |
| 982 | 12×12 | 16×14 | 5,5 / 4,5 |
| 661 | sin par identificado | sin par identificado | — |

En Bertone se usaron los datos de inyección `567A/56E4` y de avance `5A67/5AD1`
(HIGH/LOW). El mapa de avance `5743` pertenece a otra variante. En la 661 hay tablas
de carga extensa y una selección por temperatura de admisión que debe mantenerse separada.

## Implicaciones para la herramienta

1. **Vista virtual primero.** Conservar las dos direcciones originales por celda común.
   Al editar un borde idéntico, previsualizar los dos cambios como una transacción.
   Si hay conflicto, mostrar ambos valores y mantenerlos independientes. Conservar los
   mapas físicos para exportar ROM y XDF. No inventar una dirección contigua para la vista.
2. **Conversión física por firmware.** Verificar el selector, umbral, límites del lector,
   otros consumidores y espacio disponible. Dos tablas de 12×6 y 12×7 ocupan 201 bytes,
   la de 12×12 ocupa 172 y deja 29 bytes. Dos tablas de 16×8 y 16×6 ocupan 278 bytes,
   14 menos que una de 16×16. No asumir que se pueden borrar variantes o utilizar relleno.
3. **Validación independiente.** El editor actual restringe cambios a datos y ejes y
   exige dimensiones y punteros estables. Una conversión física requiere un plan de
   reubicación separado, comprobar todos los destinos y rutas alternativas, recalcular
   checksum, reabrir la copia y validar la lectura en emulador o banco antes de usarla.

**La muestra HakenTT tiene checksum guardado `40CE` y calculado `65CB`.** La app la
rechaza por estructura. De los 160 destinos, 30 incumplen la validación actual. Hay huecos
después de tablas válidas y el puntero `48E2` sigue enviando a `501E`, ahora en ceros.
Corregir el checksum o aceptar relleno entre mapas no resuelve ese destino. La inspección
puntual del script no modifica el detector de producción ni habilita exportaciones.
