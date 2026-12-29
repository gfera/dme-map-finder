# Bertone 987 · Selección de mapas por codificación

La ROM de prueba `bertone.bin` guarda `C0 1E` en el registro de archivo `1F54`. Corresponde a P1. De 159 mapas base, 50 aparecen en todos los perfiles, 108 en algunos y uno en ninguno. De los 97 compatibles con P1, 47 dependen del perfil. Los 61 restantes con selector tienen ruta en otra variante.

## Inyección y avance por RPM y carga

Direcciones de datos en hexadecimal, en orden HIGH / LOW. Cada uno de los veinte mapas tiene una referencia recuperada a la consulta de inyección en `3AA8` o de avance en `36A2`.

| Perfiles | Ejemplo BA | Inyección | Avance |
|---|---|---|---|
| P1, P2, P5 a P8 | C0, C2, C8, CA, CC, CE | 567A / 56E4 | 5A67 / 5AD1 |
| P3 | C4 | 54E8 / 5552 | 58D5 / 593F |
| P4 | C6 | 54E8 / 5552 o 55B1 / 561B | 599E / 5A08 |
| P9 | D0 | 5356 / 53C0 | 5743 / 57AD |
| P10 | D2 | 5356 / 53C0 o 541F / 5489 | 580C / 5876 |

Los selectores de avance en `7C16` y combustible en `7CB6` priorizan BA.4. Si vale cero, BA.2 sólo elige la familia intermedia cuando BA.3 está apagado. BA.1 distingue las dos ramas dentro de las familias superior e intermedia. Al pasar de C0 a C2 se sustituyen siete mapas auxiliares, pero se conservan ambos pares principales. Las matrices crudas de avance de P4 y P10 coinciden entre sí a pesar de ocupar direcciones distintas.

En P4 y P10 el selector de combustible incluye histéresis. Consulta el bit 75 y la RAM indirecta A4. Se conservan las dos salidas posibles sin asignar una magnitud física a A4. En P1, dentro de las rutas normales de carga, RAM 40 selecciona HIGH al superar 72 en inyección y 80 en avance (decimal). Otras condiciones pueden evitar esas consultas.

El mapa de datos `4870` (cabecera `486C`, valores `80 80`) figura al inicio de siete secciones de punteros. Ninguna lista recuperada lo selecciona. Es compatible con una entrada de reserva, pero se desconoce su función. Falta la ROM interna del procesador.

## Método y límites

Ejecutar `bun scripts/bertone-coding.ts` para reproducir las dos tablas siguientes. El script recorre los 65.536 estados de RAM BA/BB sobre las instrucciones de 18 rutinas de esta muestra. Agrupa las listas resultantes y contrasta un representante por grupo con el analizador del proyecto en una copia en memoria. Los perfiles P1 a P10 son etiquetas locales. Cada bit indicado en la última columna cambia la inclusión del mapa para al menos una combinación de los demás bits.

Los bits 1 a 4 de BA bastan para distinguir las listas. BA.5 también se lee en 7E40 y modifica BC.0 sin cambiar la lista. El resultado no excluye efectos de BB u otros bits fuera de estas rutinas. Los estados enumerados no necesariamente son codificaciones válidas de fábrica. Por ejemplo, FF FF repetido se interpretaría como registro en blanco. El análisis no demuestra ejecución real, significado comercial de cada variante ni equivalencia de calibraciones. Los nombres de la aplicación incluyen inferencias.

| Perfil | BA & 0x1E (hex) | Combinaciones | Mapas |
|---|---|---:|---:|
| P1 | 00 | 4096 | 97 |
| P2 | 02 | 4096 | 97 |
| P3 | 04 | 4096 | 97 |
| P4 | 06 | 4096 | 99 |
| P5 | 08 | 4096 | 97 |
| P6 | 0A | 4096 | 97 |
| P7 | 0C | 4096 | 97 |
| P8 | 0E | 4096 | 97 |
| P9 | 10, 14, 18, 1C | 16384 | 97 |
| P10 | 12, 16, 1A, 1E | 16384 | 99 |

| Datos (hex) | Nombre en la aplicación | Perfiles compatibles | Bits de BA que afectan la selección |
|---|---|---|---|
| 4870 | 2x1 CTS | Ninguno | — |
| 4880 | 12x1 CTS Linearization | Todos | — |
| 4891 | Start: end speed vs CTS | Todos | — |
| 4898 | Start: second phase speed vs CTS | Todos | — |
| 489F | 3x1 Injector constant | P3, P4, P9, P10 | 2, 3, 4 |
| 48AA | 6x1 CTS | P3, P4, P9, P10 | 2, 3, 4 |
| 48B8 | 6x1 CTS | P3, P4, P9, P10 | 2, 3, 4 |
| 48C4 | Injector dead time | Todos | — |
| 48D0 | Load filter vs RPM | Todos | — |
| 48DE | Load filter vs RPM | Todos | — |
| 48EC | Load filter vs RPM | Todos | — |
| 48FD | Acceleration enrichment | P3, P4, P9, P10 | 2, 3, 4 |
| 4910 | Acceleration enrichment vs CTS | P3, P4, P9, P10 | 2, 3, 4 |
| 491D | 6x1 CTS | Todos | — |
| 4933 | 6x6 RPM vs Idle Fuel Trim | Todos | — |
| 495D | 4x1 RPM | P3, P4, P9, P10 | 2, 3, 4 |
| 4967 | 4x1 CTS | P3, P4, P9, P10 | 2, 3, 4 |
| 497C | Fuel correction vs IAT | P3, P4, P9, P10 | 2, 3, 4 |
| 49AC | Warm-up enrichment vs CTS | P3, P4, P9, P10 | 2, 3, 4 |
| 49BC | Warm-up enrichment weight | P3, P4, P9, P10 | 2, 3, 4 |
| 49CD | Warm-up enrichment vs CTS | P3, P4, P9, P10 | 2, 3, 4 |
| 49D7 | Warm-up enrichment weight | P1, P3, P5, P7, P9 | 1 |
| 49E1 | After-start enrichment vs CTS | P1, P3, P5, P7, P9 | 1 |
| 49ED | Hot after-start enrichment vs IAT | Todos | — |
| 49F7 | Hot after-start enrichment vs time | Todos | — |
| 4A02 | Start fuel vs CTS | P1, P3, P5, P7, P9 | 1 |
| 4A0B | Start fuel decay vs ignition events | Todos | — |
| 4A11 | 2x1 RPM | Todos | — |
| 4A19 | Hot start fuel vs IAT | Todos | — |
| 4A23 | 4x1 Unknown 0x9d | Todos | — |
| 4A2B | Warm-up enrichment weight | P2, P4, P6, P8, P10 | 1 |
| 4A35 | After-start enrichment vs CTS | P2, P4, P6, P8, P10 | 1 |
| 4A42 | Start fuel vs CTS | P2, P4, P6, P8, P10 | 1 |
| 4A4C | 3x1 Injector constant | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4A57 | 6x1 CTS | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4A65 | 6x1 CTS | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4A76 | Acceleration enrichment | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4A89 | Acceleration enrichment vs CTS | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4A94 | 4x1 RPM | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4A9E | 4x1 CTS | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4AB5 | Fuel correction vs IAT | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4AEF | Warm-up enrichment vs CTS | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4AFF | Warm-up enrichment weight | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4B10 | Warm-up enrichment vs CTS | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4B1C | Overrun: resume speed vs CTS | P1, P3, P5, P7, P9 | 1 |
| 4B26 | Overrun: resume speed vs RPM drop | Todos | — |
| 4B30 | Overrun: load threshold | Todos | — |
| 4B3A | Overrun: resume speed vs CTS | P2, P4, P6, P8, P10 | 1 |
| 4B44 | Ignition offset vs RPM | Todos | — |
| 4B4C | Start ignition vs CTS | P1, P3, P5, P7, P9 | 1 |
| 4B55 | After-start ignition amount vs CTS | P3, P4, P9, P10 | 2, 3, 4 |
| 4B61 | After-start idle ignition vs CTS | P3, P4, P9, P10 | 2, 3, 4 |
| 4B6B | Idle ignition correction vs CTS | P3, P4, P9, P10 | 2, 3, 4 |
| 4B7E | After-start ignition weight | P3, P4, P9, P10 | 2, 3, 4 |
| 4BAE | After-start ignition vs CTS | P3, P4, P9, P10 | 2, 3, 4 |
| 4BBD | High-load ignition correction vs CTS | Todos | — |
| 4BC6 | High-load ignition correction vs IAT | Todos | — |
| 4BD5 | Temperature ignition retard (CTS × IAT) | P3, P4, P9, P10 | 2, 3, 4 |
| 4BF8 | Temperature retard weight | P3, P4, P9, P10 | 2, 3, 4 |
| 4C5E | Temperature retard weight WOT | P3, P4, P9, P10 | 2, 3, 4 |
| 4C7D | Retard before enrichment | P3, P4, P9, P10 | 2, 3, 4 |
| 4CA3 | Retard before enrichment WOT | Todos | — |
| 4CC0 | Ignition Dwell | Todos | — |
| 4D1A | 4x1 RPM | Todos | — |
| 4D24 | 4x1 RPM | Todos | — |
| 4D2C | Start ignition vs CTS | P2, P4, P6, P8, P10 | 1 |
| 4D35 | After-start ignition amount vs CTS | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4D41 | After-start idle ignition vs CTS | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4D4B | Idle ignition correction vs CTS | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4D5E | After-start ignition weight | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4D8E | After-start ignition vs CTS | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4DA3 | Temperature ignition retard (CTS × IAT) | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4DC6 | Temperature retard weight | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4E2C | Temperature retard weight WOT | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4E4B | Retard before enrichment | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4E6F | 4x1 RPM | Todos | — |
| 4E7F | 4x4 IAT vs CTS | P1, P3, P5, P7, P9 | 1 |
| 4E9B | 4x4 IAT vs CTS | P2, P4, P6, P8, P10 | 1 |
| 4EB1 | 4x1 RPM | P1, P2, P9, P10 | 2, 3, 4 |
| 4EC3 | Idle air pilot | P3, P4, P9, P10 | 2, 3, 4 |
| 4EE7 | Idle air pilot | Todos | — |
| 4EFE | Start idle air vs CTS | P1, P3, P5, P7, P9 | 1 |
| 4F08 | Start idle air vs RPM | Todos | — |
| 4F11 | 4x1 CTS | P3, P4, P9, P10 | 2, 3, 4 |
| 4F1D | 6x1 CTS | Todos | — |
| 4F2A | Start idle air vs CTS | P2, P4, P6, P8, P10 | 1 |
| 4F35 | 4x1 RPM | P3, P4, P5, P6, P7, P8 | 2, 3, 4 |
| 4F47 | Idle air pilot | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4F65 | 4x1 CTS | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4F6F | 4x1 RPM | Todos | — |
| 4F7A | 5x1 Load | Todos | — |
| 4F85 | Idle target filter vs CTS | Todos | — |
| 4F8F | Idle control start speed vs CTS | Todos | — |
| 4F99 | Idle speed | Todos | — |
| 4FA3 | Idle speed | Todos | — |
| 4FAD | Idle speed | Todos | — |
| 4FB7 | Idle control integral gain | P3, P4, P9, P10 | 2, 3, 4 |
| 4FC1 | Idle control integral gain | P3, P4, P9, P10 | 2, 3, 4 |
| 4FCB | Idle control proportional gain | P3, P4, P9, P10 | 2, 3, 4 |
| 4FD5 | Idle control load limit vs CTS | Todos | — |
| 4FDF | Idle control addition vs RPM | Todos | — |
| 4FE9 | Idle control integral gain | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4FF3 | Idle control integral gain | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 4FFD | Idle control proportional gain | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 5008 | Battery voltage correction | Todos | — |
| 501B | 5x5 CTS vs IAT | Todos | — |
| 503A | 4x1 CTS | Todos | — |
| 504F | Lambda control parameter | Todos | — |
| 5087 | Lambda control parameter | Todos | — |
| 50AD | Lambda control parameter | P1, P2, P3, P4, P5, P6, P9, P10 | 2, 3, 4 |
| 50CD | Lambda control parameter | Todos | — |
| 50DF | Lambda control parameter | Todos | — |
| 50F5 | 4x1 RPM | Todos | — |
| 5101 | 6x1 RPM | P3, P4, P9, P10 | 2, 3, 4 |
| 5117 | 6x6 RPM vs Load | P3, P4, P9, P10 | 2, 3, 4 |
| 5143 | 6x1 RPM | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 5159 | 6x6 RPM vs Load | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 518B | Lambda control parameter | P7, P8 | 2, 3, 4 |
| 51AD | 8x1 RPM | Todos | — |
| 51BB | Overrun end ignition retard | P3, P4, P9, P10 | 2, 3, 4 |
| 51C3 | Advance Start (BTDC) | Todos | — |
| 51D4 | Advance Idle (BTDC) | P3, P4, P9, P10 | 2, 3, 4 |
| 51FE | Advance WOT (BTDC) | P9, P10 | 4 |
| 5214 | Idle stabilization ignition | P3, P4, P9, P10 | 2, 3, 4 |
| 521E | Idle stabilization ignition | P3, P4, P9, P10 | 2, 3, 4 |
| 522D | Fuel Idle (AFR) | P3, P4, P9, P10 | 2, 3, 4 |
| 524B | Fuel WOT (AFR) | P9, P10 | 4 |
| 526D | Advance WOT (BTDC) | P3, P4 | 2, 3, 4 |
| 528F | Fuel WOT (AFR) | P3, P4 | 2, 3, 4 |
| 52A5 | Overrun end ignition retard | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 52B8 | Advance Idle (BTDC) | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 52E2 | Advance WOT (BTDC) | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 52F8 | Idle stabilization ignition | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 5302 | Idle stabilization ignition | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 5311 | Fuel Idle (AFR) | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 532F | Fuel WOT (AFR) | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 5356 | Fuel High (AFR) | P9, P10 | 4 |
| 53C0 | Fuel Low (AFR) | P9, P10 | 4 |
| 541F | Fuel High (AFR) | P10 | 1, 4 |
| 5489 | Fuel Low (AFR) | P10 | 1, 4 |
| 54E8 | Fuel High (AFR) | P3, P4 | 2, 3, 4 |
| 5552 | Fuel Low (AFR) | P3, P4 | 2, 3, 4 |
| 55B1 | Fuel High (AFR) | P4 | 1, 2, 3, 4 |
| 561B | Fuel Low (AFR) | P4 | 1, 2, 3, 4 |
| 567A | Fuel High (AFR) | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 56E4 | Fuel Low (AFR) | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 5743 | Advance High (BTDC) | P9 | 1, 4 |
| 57AD | Advance Low (BTDC) | P9 | 1, 4 |
| 580C | Advance High (BTDC) | P10 | 1, 4 |
| 5876 | Advance Low (BTDC) | P10 | 1, 4 |
| 58D5 | Advance High (BTDC) | P3 | 1, 2, 3, 4 |
| 593F | Advance Low (BTDC) | P3 | 1, 2, 3, 4 |
| 599E | Advance High (BTDC) | P4 | 1, 2, 3, 4 |
| 5A08 | Advance Low (BTDC) | P4 | 1, 2, 3, 4 |
| 5A67 | Advance High (BTDC) | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 5AD1 | Advance Low (BTDC) | P1, P2, P5, P6, P7, P8 | 2, 3, 4 |
| 5B1E | Closed throttle threshold | Todos | — |
| 5B2A | Full throttle threshold | Todos | — |
| 5B42 | 6x7 RPM vs TPS | Todos | — |
