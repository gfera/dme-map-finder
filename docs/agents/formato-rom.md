# Formato de la ROM

Qué se sabe del binario y con qué certeza. Los datos salen de las 5 ROMs de `tests/fixtures/`, salvo donde
se cita otra fuente. "Inferido" quiere decir que los números encajan, pero que nadie lo confirmó en
el código de la ECU.

Los valores de 16 bits son big-endian. Las direcciones son las del archivo `.bin`, no las del mapa
de memoria de la CPU.

## Disposición general

| | ROM de 32K (`0x8000`) | ROM de 64K (`0x10000`) |
| --- | --- | --- |
| Checksum guardado | `0x1F00`–`0x1F01` | `0xFF00`–`0xFF01` |
| Part number | `0x1F02`–`0x1F0B` | `0xFF02`–`0xFF0B` |
| Cálculo del checksum | `Σ 0x0000–0x1EFF + Σ 0x2000–0x7FFF + 0xB51F` | `Σ 0x0000–0xFEFF`, sin constante |
| Soportado por la app | sí | sí (el rev limiter no) |

- El checksum es la suma de bytes módulo 65536. El de 32K viene de `checksum.txt` y coincide en las
  4 ROMs. El de 64K es inferido: coincide exacto (`0xD2CF`), pero hay una sola ROM para probarlo.
- La app sólo acepta archivos de 32K o 64K y muestra un error con cualquier otro tamaño.
- El part number son 10 dígitos ASCII **al revés**: `5710021620` es `0261200175`. Por eso
  `findPartNumber` busca `620`, que es `026` invertido.

## Tabla de punteros

Lista de direcciones de 16 bits, una por mapa. Su posición cambia en cada ROM. Ahora se obtiene de
una secuencia de instrucciones 8051 presente en las cinco muestras:

```
75 73 HH 75 74 LL 75 75 40 75 76 00 22
MOV 73h,#HH; MOV 74h,#LL; MOV 75h,#40h; MOV 76h,#00h; RET
```

`HH:LL` es el inicio de la tabla. No se busca cerca de una dirección fija. Después se exige una
lista contigua terminada en `FFFF`, con al menos dos destinos únicos dentro del archivo y posteriores
a la tabla. Cada destino salvo el último debe tener estructura y tamaño exactos hasta el siguiente;
el último exige descriptores conocidos y datos completos. Si hay cero o varias tablas válidas, se
rechaza la carga. Referencias repetidas a la misma tabla se agrupan.

| ROM | Instrucciones de inicio | Tabla [inicio, fin) | Punteros únicos | Helper AFM → datos |
| --- | --- | --- | --- | --- |
| `318i_175_soft1267356378.bin` | `0x7930` | `0x45C0`–`0x46EC` | 145 | `0x7921` → `0x4700` |
| `bertone.bin` | `0x7B9D` | `0x45D0`–`0x471A` | 159 | `0x7B8E` → `0x4720` |
| `m42b18_070.bin` | `0x7679` | `0x4600`–`0x475C` | 168 | `0x766A` → `0x4770` |
| `m43b18_661.bin` | `0x8CB2` | `0x4510`–`0x46BE` | 210 | `0x8C9F` → `0x4700` |
| `m43b18_982.bin` | `0x76F9` | `0x4590`–`0x46F8` | 174 | `0x76EA` → `0x4700` |

Es una firma de esta familia de firmware, **no un desensamblador que pruebe ejecución**. Un firmware
con otros registros o rutina de acceso se rechaza hasta documentar su formato. Las pruebas de
reubicación cubren tablas impares y mapas por encima de `0x8000`; no significan que cualquier ROM
8051 esté soportada. Un mapa dañado invalida la tabla completa: no se exporta una interpretación parcial.

## Estructura de un mapa

```
[desc X][n][n deltas]                      [n datos]          mapa de una dimensión
[desc X][n][n deltas] [desc Y][m][m deltas] [n × m datos]     mapa de dos dimensiones
```

- **Descriptor:** dirección RAM de la variable de entrada. Por eso depende del firmware: en
  Motronic 1.7, `0x3B` es RPM; en el DME del Porsche 951, RPM es `0x37`
  ([fuente](https://jhnbyrn.github.io/951-KLR-PAGES/dme_map_info.html)).
- **Ejes:** `valor[i] = 256 − Σ raw[i..n−1]`.
- **Datos:** por columnas. Primero todos los Y del primer X, después los del segundo, etc.
- **Tamaño:** `2 + 2n` en una dimensión y `4 + n + m + n·m` en dos. En un mapa bien detectado, el
  tamaño es **exactamente** la distancia al siguiente puntero. Es la mejor señal de validez que hay.

Ejemplo real, `bertone.bin` en `0x572C` ("Advance High", 12x7):

```
3B 0C | 07 0D 0C 0D 0C 17 05 05 11 0D 0C 6A    X: RPM, 12 valores
40 07 | 0A 0A 0A 0A 0A 0A 74                   Y: carga, 7 valores
2F 25 21 1F 1D 1D 1C | 35 2E 27 …              datos desde 0x5743

X = 720 1000 1520 2000 2520 3000 3920 4120 4320 5000 5520 6000 rpm
Y = 4 4.5 5 5.5 6 6.5 7 ms
primera columna (720 rpm) = 12.75 5.25 2.25 0.75 -0.75 -0.75 -1.5 °BTDC
```

### Descriptores

La lista está en `src/utils/map-descriptors.ts`. Los que usa la clasificación son `0x3B` RPM, `0x40`
carga (ms), `0x38` CTS (temperatura de refrigerante), `0x37` IAT (temperatura de aire) y `0x36`
voltaje.

**La estructura valida los límites de un candidato referenciado; no demuestra su función. El descriptor ayuda a ponerle nombre.** En las
5 ROMs, los 851 punteros (sin contar el último de cada tabla) llevan a un mapa con encaje exacto, esté o
no su descriptor en la lista. Por eso la app acepta mapas con descriptor desconocido cuando encajan, y
los titula `4x1 Unknown 0x9d`. Sólo el último mapa de la tabla, que no tiene con qué compararse, exige un
descriptor conocido.

Son bytes de RAM interna de la CPU. El código identifica tres que todavía no tienen nombre en la lista:
`0x5A` cuenta encendidos desde el arranque, `0x9D` es el tiempo desde el arranque y `0x9F` la caída de
RPM. `0xA4` son pulsos, muy probablemente de velocidad del vehículo. `0x03` es el registro R3, así que
su significado depende de quién llama (en ralentí, el error de velocidad en pasos de 10 rpm).

Ejemplos, y los que faltan identificar (`0xA3`, `0x33`, `0x35`, `0x32`):

| Eje | Descriptor | Ejemplos |
| --- | --- | --- |
| X | `0x9D` | 4x1, en las 5 ROMs (`bertone` `0x49F1`) |
| X | `0x5A` | 2x1 o 3x1, en las 5 (`bertone` `0x4A07`) |
| X | `0x9F` | 4x1, en las 5 (`bertone` `0x4B20`) |
| X | `0xA4` | 5x1, en `m43b18_982` (`0x532B`) y `m43b18_661` (`0x56F0`) |
| X | `0xA3` | 2x1, en `318i_175` (`0x4959`) |
| X | `0x33`, `0x35` | en `m43b18_661` (`0x581C`, `0x56FC`) |
| Y | `0x32` | 5x5, en `318i_175` (`0x57B6`) |

Se exige que los ejes y datos estén completos y que la suma de deltas esté entre 1 y 256. Los deltas
cero internos se permiten: aparecen en `318i_175` en `0x5746` y `0x5792`. Un `span` finito que no
coincida exactamente se rechaza aunque el descriptor sea conocido. El último mapa conserva evidencia
más débil (`terminal-descriptors`), frente a `exact-span` en los demás.

Un eje de un solo valor no se admite: el modelo usa "1 valor" para decir "no hay eje".

### Conversiones

Están en `src/utils/unit-converters.ts`. Las que importan: avance `(X − cero)·0.75` (°BTDC), AFR
`1881.6 / X` (128 = 14.7), carga `X·0.05` (ms), RPM `X·40`.

**El cero del avance depende de la ROM:** 30 en las M42 y bertone (`X·0.75 − 22.5`) y **60 en las M43**
982 y 661 (`X·0.75 − 45`). `ignitionConverter` lo lee de la subrutina que suma términos al ángulo.
La 661 (64K) además usa otra escala de voltaje (`X·0.0941`, que deja sus ejes en los mismos 6, 8, 10, 12,
14 y 16 V) y de refrigerante (`X·0.706 − 40`, estimada comparando ejes equivalentes de la 982).

`CCoolant` (`X·0.65 − 33.5`, igual que IAT) y `CAirMass` (`X·0.2`) se tomaron de lo que ya mostraba la
pantalla. **Ninguna de las dos está verificada contra un sensor:** ver [mejoras.md](mejoras.md#decisiones-abiertas).

## Corte de RPM

Sólo para ROMs de 32K se buscan **todas** las apariciones de `FF FF 02 01 01`. Se exige exactamente
un par de candidatos con datos completos y RPM plausibles; hits inválidos tempranos no ocultan los
posteriores. Cero, uno o más de dos candidatos válidos dejan el limitador sin detectar. Es todavía una
heurística, no una identificación por uso en código. El byte en `+7` es el valor y el de `+8`
el exponente: `RPM = 7.500.000 / (valor · 2^exponente)`. El XDF usa la misma ecuación, con el exponente ya
calculado (`7500000/(X*8)`).

| ROM | Bytes en `+5…` | RPM |
| --- | --- | --- |
| `318i_175` | `54 50 90 03` | 6510 |
| `bertone` | `44 50 97 03` | 6209 |
| `m42b18_070` | `54 28 8E 03` | 6602 |
| `m43b18_982` | `44 3C 97 03` | 6209 |
| `m43b18_661` (64K) | `04 18 07 04 44 97 A2` | no se detecta |

En la de 64K el formato es otro y el cálculo da 66964. Además del filtro de 1000–12000 RPM, ahora se rechaza explícitamente ese layout: ni siquiera una
coincidencia accidental con RPM plausibles debe activar la interpretación de 32K. La investigación posterior
ubicó un lector en `0x32C4` y bloques de constantes en `0x4274` y `0x42B5`: la mantisa principal está en
`+10` respecto de la firma, la alternativa en `+11` y el exponente en `+12`. El bit `0x4B` selecciona
la alternativa; no está demostrado que sea histéresis. Ver
[la evidencia y los límites de esta interpretación](investigacion-semantica.md#corte-de-rpm-y-la-supuesta-histéresis).

## AFM (caudalímetro)

Se decodifican helpers `90 HH LL 22` (`MOV DPTR,#dirección; RET`) y se valida el bloque de 48 bytes
referenciado. El helper debe estar fuera del bloque. Ya no se usa la primera aparición de `00 01 02`.
Mantisas y muestras finas deben estar normalizadas (128–255); la curva reconstruida de 256 muestras
ha de crecer estrictamente, con saltos de como máximo 10%, también entre segmentos. En las muestras
el paso es aproximadamente 1.8%; 10% es una tolerancia conservadora, no una constante física verificada.
Se exige un único bloque válido; si hay varios, no se elige arbitrariamente. Ahí hay tres tablas seguidas:

| Nombre en la app | Bytes | Contenido (inferido) |
| --- | --- | --- |
| AFM Scale Factor | 8 | mantisa de cada segmento |
| AFM Segment Exponents | 8 | exponente de cada segmento, con signo (`FC` = −4) |
| AFM Voltage Transfer | 32 | curva fina dentro de un segmento |

Las tres forman una única curva exponencial para los 256 valores del ADC:

```
caudal(adc) ∝ fina[adc & 31] · mantisa[adc >> 5] · 2^exponente[adc >> 5]
```

Coincide en las 5 ROMs: la razón entre segmentos es ≈ 1.78, igual al paso fino elevado a la 32.

## Línea base

Los valores de referencia de las 5 ROMs (part number, checksum, tabla de punteros, cantidad de mapas, corte
de RPM) están en `tests/rom.ts` y los comprueba `bun run test`. Eran otros antes de la corrección de la
detección: con el código viejo, `m43b18_661` daba 155 mapas, sin part number y con 123 mapas bien leídos.
Hoy da 247.

## Auditoría reproducible de detección (2026-12-16)

```
bun scripts/analyze-rom.ts tests/fixtures/*.bin
```

Emite un objeto JSON por archivo: referencias de firmware, límites de tabla, cantidad de encajes
exactos, mapas terminales, AFM, limitadores y evidencia por mapa. Sale con error si el tamaño no se
soporta o no hay una tabla inequívoca. No modifica el archivo.

La investigación comparó 856 mapas base (851 con límite siguiente, 5 terminales), 212 tablas de ejes,
15 tablas AFM y 8 limitadores: 1091 resultados. Las direcciones, nombres, categorías, ejes y valores
coinciden con la línea base anterior. Los cambios corrigen falsos positivos en entradas adversarias,
no aumentan artificialmente el número de mapas de las muestras. `tests/detection.test.ts` cubre
reubicación, ambigüedad, truncamiento, deltas inválidos, patrones señuelo y ruido determinista.

No se puede deducir el significado de cada mapa sólo por su forma o rango. La explicación de
[lectura de mapas del DME 951](https://jhnbyrn.github.io/951-KLR-PAGES/dme_map_info.html) describe cómo
seguir el uso del resultado para identificar su función; sus direcciones RAM y conversiones no se
trasladan a BMW. La [investigación directa de M1.7](https://www.r3vlimited.com/board/forum/e30-technical-forums/engine-drivetrain/alternative-tuning-w-a-r-megasquirt-etc/375887-documentary-motronic-1-7-diy-reverse-engineering/page6?view=stream)
identifica el SAB80C515 y diferencias entre variantes. Aquí se decodifican firmas de instrucciones;
falta seguir las llamadas, interpolación y consumidores para confirmar etiquetas y conversiones.
