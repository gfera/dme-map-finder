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

Lista de direcciones de 16 bits, una por mapa. Es lo que permite encontrarlos. **Su posición cambia
en cada ROM**, así que `findPointerTable` la busca: parte de `0x45D0`, retrocede mientras haya
punteros y avanza hasta cuatro palabras que no lo sean. Un puntero es un valor entre `0x4700` y `0x7FFF`.

| ROM | Inicio | Fin (exclusivo) | Punteros únicos |
| --- | --- | --- | --- |
| `318i_175_soft1267356378.bin` | `0x45C0` | `0x46EC` | 145 |
| `bertone.bin` | `0x45D0` | `0x471A` | 159 |
| `m42b18_070.bin` | `0x4600` | `0x475C` | 168 |
| `m43b18_661.bin` | `0x4510` | `0x46BE` | 210 |
| `m43b18_982.bin` | `0x4590` | `0x46F8` | 174 |

Los límites son estimados. Si aparece una ROM cuya tabla no se detecta bien, el síntoma es que
`tests/maps.test.ts` ("sizes every map to exactly the space up to the next one") falla.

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

**La estructura alcanza para detectar un mapa; el descriptor sólo hace falta para ponerle nombre.** En las
5 ROMs, los 851 punteros (sin contar el último de cada tabla) llevan a un mapa con encaje exacto, esté o
no su descriptor en la lista. Por eso la app acepta mapas con descriptor desconocido cuando encajan, y
los titula `4x1 Unknown 0x9d`. Sólo el último mapa de la tabla, que no tiene con qué compararse, exige un
descriptor conocido.

Falta identificar estos, los más repetidos:

| Eje | Descriptor | Ejemplos |
| --- | --- | --- |
| X | `0x9D` | 4x1, en las 5 ROMs (`bertone` `0x49F1`) |
| X | `0x5A` | 2x1 o 3x1, en las 5 (`bertone` `0x4A07`) |
| X | `0x9F` | 4x1, en las 5 (`bertone` `0x4B20`) |
| X | `0xA4` | 5x1, en `m43b18_982` (`0x532B`) y `m43b18_661` (`0x56F0`) |
| X | `0xA3` | 2x1, en `318i_175` (`0x4959`) |
| X | `0x33`, `0x35` | en `m43b18_661` (`0x581C`, `0x56FC`) |
| Y | `0x32` | 5x5, en `318i_175` (`0x57B6`) |

Un eje de un solo valor no se admite: el modelo usa "1 valor" para decir "no hay eje".

### Conversiones

Están en `src/utils/unit-converters.ts`. Las que importan: avance `X·0.75 − 22.5` (°BTDC), AFR
`1881.6 / X` (128 = 14.7), carga `X·0.05` (ms), RPM `X·40`.

`CCoolant` (`X·0.65 − 33.5`, igual que IAT) y `CAirMass` (`X·0.2`) se tomaron de lo que ya mostraba la
pantalla. **Ninguna de las dos está verificada contra un sensor:** ver [mejoras.md](mejoras.md#decisiones-abiertas).

## Corte de RPM

Se busca el patrón `FF FF 02 01 01`, que aparece dos veces. El byte en `+7` es el valor y el de `+8`
el exponente: `RPM = 7.500.000 / (valor · 2^exponente)`. El XDF usa la misma ecuación, con el exponente ya
calculado (`7500000/(X*8)`).

| ROM | Bytes en `+5…` | RPM |
| --- | --- | --- |
| `318i_175` | `54 50 90 03` | 6510 |
| `bertone` | `44 50 97 03` | 6209 |
| `m42b18_070` | `54 28 8E 03` | 6602 |
| `m43b18_982` | `44 3C 97 03` | 6209 |
| `m43b18_661` (64K) | `04 18 07 04 44 97 A2` | no se detecta |

En la de 64K el formato es otro y el cálculo da 66964. Como ese valor es imposible, se descarta todo
resultado fuera de 1000–12000 RPM y la ROM queda sin limitadores. El `97` en `+10` es el mismo valor que
usa la `m43b18_982`, lo que sugiere que el limitador está ahí. Sin confirmar.

## AFM (caudalímetro)

Se busca la primera aparición de `00 01 02` y se retroceden 13 bytes. Ahí hay tres tablas seguidas:

| Nombre en la app | Bytes | Contenido (inferido) |
| --- | --- | --- |
| AFM Scale Factor | 8 | mantisa de cada segmento |
| AFM 2 | 8 | exponente de cada segmento, con signo (`FC` = −4) |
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
