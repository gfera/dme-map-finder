# Investigación semántica de las ROMs — 2026-12-17

> Las dos primeras investigaciones dejaron abiertos el significado de los bits de estado, el signo de la
> corrección CTS × IAT y el limitador de 64K. La
> [tercera](#bits-de-estado-y-roles-tercera-investigación) los resuelve: donde difieran, vale esa sección.

## Resultado y alcance

Se examinaron las cinco muestras, sus tablas, los selectores y consumidores concretos del firmware.
La estructura de un mapa y su función son evidencias distintas. Esta investigación agrega herramientas
para seguir la segunda; **no confirma todos los nombres actuales ni todas sus unidades**.

Resultados principales:

- Hay una indirección adicional entre la rutina que pide un mapa y la tabla de punteros. Los
  selectores explican por qué tablas parecidas pueden pertenecer a distintas variantes de calibración.
- En `bertone.bin` se puede seguir una tabla CTS × IAT hasta una corrección escalada del cálculo de
  encendido. No es simplemente otra tabla de avance absoluto.
- Los dos limitadores actuales de cada ROM de 32K pertenecen a bloques alternativos de constantes;
  sus valores coinciden. No constituyen evidencia de un par corte/reanudación.
- En la ROM de 64K se localizaron dos umbrales por bloque, con un selector de estado explícito. El
  segundo **no se ha confirmado como histéresis**: su bit de selección también aparece en diagnóstico.
- Se corrigieron dos falsos positivos posibles de clasificación, reproducidos con mapas sintéticos:
  una superficie CTS × IAT ya no pasa por curva de ralentí, y RPM × IAT conserva valores crudos cuando
  encaja tanto en el rango supuesto de avance como en el de AFR.

Las cinco ROMs mantienen sus cantidades originales: 202, 214, 213, 247 y 215 resultados. Ningún `.bin`
se modificó. El exportador y las conversiones existentes no se cambiaron. En la implementación posterior, dos tablas CTS × IAT reciben una etiqueta estática `Firmware-linked`
mediante firmas de código y selectores verificados, con las limitaciones visibles también en XDF.
Las demás hipótesis no se presentan como definiciones confirmadas.

## Reproducir

```sh
bun scripts/research-rom.ts tests/fixtures/*.bin
bun scripts/research-rom.ts tests/fixtures/bertone.bin --selectors 0x4632 0x40ac 17
bun run test tests/rom-research.test.ts tests/detection.test.ts
```

El primer comando emite un objeto JSON por archivo, con SHA-256, familias de tablas de temperatura,
coincidencias exactas, firmas de lectores de período y pares de bloques candidatos. El segundo agrega
la resolución de 17 selectores cuyas bases se obtuvieron del código. Las direcciones del JSON son
números decimales; las de esta nota son hexadecimales y corresponden al archivo.

El escáner busca firmas de instrucciones. **No es un desensamblador de flujo completo ni prueba que
un camino se ejecute.** Una coincidencia puede existir en datos, código inactivo o firmware modificado.
No se debe usar su resultado automáticamente para cambiar nombres, ecuaciones o descartar mapas.
Los tests comprueban lectura, límites y contradicciones, no validación física.

## Direcciones de archivo y CPU

Las ROMs de 32K no incluyen los 8K internos de la CPU. Según la investigación de hardware de M1.7,
el tramo del archivo `0000–1FFF` corresponde a CPU `8000–9FFF`; el resto conserva dirección. La
muestra de 64K sí contiene las rutinas bajas. Por eso un `LCALL 0400` en las de 32K no debe seguirse
hacia el offset `0400` del archivo como si fuese esa rutina.

El decoder de mapas en `0400` se examinó en `m43b18_661.bin`. Su compatibilidad con las otras cuatro
muestras se apoya en llamadas y selectores coherentes, pero sus ROMs internas exactas siguen faltando.
No se copió una ROM interna ajena dentro de las muestras.

## Selectores: más información que la forma del mapa

En la rutina `0400` de la muestra de 64K:

1. RAM `73:74` contiene la base de una sección de la tabla de punteros.
2. RAM `75:76` contiene la base de una lista de selectores de un byte.
3. R2 selecciona un elemento de esa lista; la rutina incrementa R2 para la próxima consulta.
4. `FF` indica ausencia de mapa. En otro caso, `selector & FE` es el desplazamiento en bytes dentro
   de la sección de punteros. El bit 0 distingue curva de superficie.
5. El puntero resultante conduce a la tabla de ejes/datos que ya interpreta la aplicación.

Esto permite reconstruir **roles compartidos entre bancos**. Dos tablas idénticas no son por eso
falsos positivos: pueden ser destinos distintos de selectores válidos. Tampoco la ausencia de una
referencia directa a la dirección de un mapa demuestra que esté sin uso.

Ejemplo de `bertone.bin`: el helper que comienza en `7BC8` carga base de punteros `4632`. Según bits
de RAM indirecta `BA`, elige listas `40AC`, `40BD`, `40CE`, `40DF`, `40F0` o `4101`. Los significados
físicos de esos bits no quedaron establecidos; no se los llama automáticamente frío/caliente,
manual/automático o combustible de distinto octanaje.

| Slot de `40AC` | Selector | Mapa | Uso observado |
| --- | --- | --- | --- |
| 7 | `10` | `4BB8`, CTS | resultado almacenado en XRAM `0228` |
| 8 | `12` | `4BC0`, IAT | resultado almacenado en XRAM `0229` |
| 9 | `15` | `4BCA`, CTS × IAT, datos `4BD5` | factor del producto de corrección |
| 10 | `17` | `4BE1`, RPM × carga | uno de los dos términos seleccionables del producto |
| 11 | `18` | `4C4C`, RPM | alternativa al slot 10 |
| 14 | `1F` | `4CA9`, RPM × voltaje | resultado limitado por abajo y escrito a RAM `55` |

La tabla `4BCA` y la `4D98` tienen contenido idéntico, pero direcciones y selectores distintos. Se
conservan ambas. La tabla CTS × IAT `500D` tiene otra forma y otro contenido; no se le transfiere el
significado sólo por compartir descriptores.

## Temperatura y encendido: evidencia concreta

En `bertone.bin`, el wrapper `2124` llama al helper `7BC8` y salta a `3469`. La secuencia en `3538` es:

```asm
MOV R2,#09h
LCALL 0400h          ; slot 9: CTS × IAT
MOV B,A
JNC siguiente
INC R2              ; escoge slot 11 en lugar de 10
siguiente:
LCALL 0400h
MUL AB
MOV R0,#39h
MOV A,B             ; byte alto: floor(producto / 256)
MOVX @R0,A          ; página 02h: XRAM 0239h
```

La condición viene de `bit44 AND NOT bit4D` en `3534–3536`; aún no se le asignó un nombre físico.
En `3642–364A` y `3659–3661` el término guardado se suma al acumulador R5. La ruta termina escribiendo
RAM `56`, y en una rama RAM `51/50` (`36EE–3712`). Las correcciones CTS/IAT de los slots 7/8 pasan por
`3716`, que calcula una resta con centro crudo `30` y saturación. Es evidencia de que no corresponde
aplicar la conversión de avance absoluto indiscriminadamente a todas las tablas de temperatura.

**Interpretación respaldada:** corrección del cálculo de encendido dependiente de CTS e IAT, modulada
por otra tabla según el estado de operación. **Pendiente:** unidades físicas exactas, signo del efecto
final, condiciones de activación y validación de cada variante. La etiqueta posterior se limita al perfil verificado; no se propaga a todas las tablas CTS/IAT.

Bosch documenta tanto correcciones por temperatura como selección de otros mapas de encendido. Esa
arquitectura general coincide con esta observación, pero el documento no identifica direcciones de
estas ROMs.

## Corte de RPM y la supuesta histéresis

### Las cuatro muestras de 32K

Los lectores comparan un período codificado en mantisa/exponente con RAM `3D/3E`. Por ejemplo, en
`bertone.bin`, `2EB9–2EC5` lee offsets `32` y `31` del bloque de constantes. El helper en `7B4E`
selecciona bases `42A4` o `42DF` (cargas DPTR en `7B6C/7B73`). Eso lleva exactamente a las dos mantisas
que ya encuentra la aplicación: `42D5` y `4310`.

| ROM | Lector | Mantisas en archivo | RPM según ecuación actual |
| --- | --- | --- | --- |
| 318i 175 | `2ED3` | `42D5`, `4313` | 6510, 6510 |
| bertone | `2EB9` | `42D5`, `4310` | 6209, 6209 |
| M42 070 | `30A2` | `42D3`, `430D` | 6602, 6602 |
| M43 982 | `30AC` | `42C3`, `42FC` | 6209, 6209 |

El lector de `bertone` inhibe una salida de combustible mediante RAM `71 = 0` en `2EE2`, condicionado
además por otros estados. En este fragmento no se ve una resta de RPM para reanudar. Esto **no prueba
que no exista histéresis en otro lugar**, ni que cualquier constante vecina sea su delta. Podría haber
filtrado, lógica temporal o estados en otra rutina.

### M43 661 de 64K

El helper en `8C6E` selecciona bases `4274` y `42B5` usando un bit de RAM indirecta `BA`. El lector de
`32C4` usa offset `34` para el exponente, y el bit `4B` para elegir mantisa: offset `32` si está apagado,
o `33` si está encendido. Se sigue una rama de inhibición que escribe `71 = 0` en `32F8`.

| Bloque | Principal | Alternativa | Exponente | Principal / alternativa |
| --- | --- | --- | --- | --- |
| `4274` | `42A6`: `97` | `42A7`: `A2` | `42A8`: `03` | 6209 / 5787 rpm |
| `42B5` | `42E7`: `97` | `42E8`: `AD` | `42E9`: `03` | 6209 / 5419 rpm |

Los RPM usan la ecuación existente `7500000 / (mantisa × 2^exponente)`; no hubo medición de banco.
El bit `4B` se escribe en `729D` y `72B7`, en una ruta con condiciones de RPM/carga, temporizadores y
llamadas a `AB36/ABB8`, que recorren y actualizan estructuras compatibles con diagnóstico. Además, la
rutina genérica `0400` también usa ese bit como indicador de selector ausente. Falta resolver su vida
útil y el orden de ejecución. **Una reducción por estado/fallo es una hipótesis más prudente que
llamar a estas alternativas «RPM de reanudación».**

No se habilitó el limitador de 64K en la aplicación: falta demostrar el estado selector, verificar la
escala de período en esa variante y validar el flujo completo. Se sustituyó la antigua conjetura de
«hay un 97 cerca» por direcciones, lector y campos concretos para continuar.

## Mejoras aplicadas y siguientes pruebas útiles

Las dos correcciones conservadoras están en `EcuMap.classify`, con tests que fallaban antes del cambio.
No cambian el conteo ni la interpretación de las cinco muestras. El rango exclusivo de avance/AFR
sigue siendo una heurística, y el nombre `Fuel Enrichment vs IAT` todavía no demuestra AFR objetivo:
en `bertone`, su slot 13 se consume en `3868–3870` mediante multiplicación. La normalización y el uso
posterior deben seguirse antes de reemplazar su unidad.

Prioridad para una siguiente investigación:

1. Completar la vida del bit `4B` y los escritores de RAM `3D/3E`; identificar si existe una condición
   separada de reanudación, y medirla con señal de RPM simulada y observación de pulsos de inyección.
2. Seguir los escritores de RAM indirecta `BA` para nombrar bancos. Conservar grupos «banco A/B» hasta
   establecer sus condiciones; una tabla idéntica puede ser válida y una tabla nunca referenciada
   directamente puede tener acceso indirecto.
3. Seguir las correcciones de encendido y combustible hasta las salidas físicas para distinguir
   avance absoluto, delta, coeficiente y umbral. No asignar a todos la misma ecuación por rango.
4. Revisar especialmente las curvas CTS llamadas ralentí por rango: `4B2E` y `4D4A` de la ROM 661 son
   candidatas a revisión por contexto, **no falsos positivos ya demostrados**.

## Fuentes consultadas

- [Bosch, M-Motronic Technical Instruction, «Controlling ignition advance angle», p. 41 impresa](https://e30goodies.com/wp-content/uploads/2018/12/Bosch-M-Motronic-Technical-Instruction.pdf): arquitectura general de correcciones y selección de mapas; no es una definición BMW M1.7.
- [Investigación original de hardware/firmware M1.7, R3VLimited, página 6](https://www.r3vlimited.com/board/forum/e30-technical-forums/engine-drivetrain/alternative-tuning-w-a-r-megasquirt-etc/375887-documentary-motronic-1-7-diy-reverse-engineering/page6?view=stream): SAB80C515, ROM interna y disposición de direcciones. Las observaciones de terceros se contrastaron con las muestras cuando fue posible.
- [Keil, tabla oficial de opcodes 8051](https://www.keil.com/support/man/docs/is51/is51_opcodes.asp) y [MOVC](https://www.keil.com/support/man/docs/is51/is51_movc.asp): decodificación de instrucciones y lectura de memoria de programa.
- [John Byrne, How the Motronic DME Maps Work](https://jhnbyrn.github.io/951-KLR-PAGES/dme_map_info.html): método de seguir consumidores para identificar funciones. Sus direcciones y conversiones Porsche no se trasladaron a BMW.

La evidencia específica de BMW en esta nota procede de las muestras locales y sus consumidores;
las fuentes generales no se usan como prueba de la semántica de una dirección concreta.


## Edición y comprobación posterior

La aplicación permite editar celdas y breakpoints, deshacer/rehacer y descargar una copia nueva.
Las conversiones estimadas siguen marcadas como tales; no se inventaron unidades para curvas de
ralentí, dwell o factores de temperatura. Los exponentes AFM se identifican por nombre y se explica
su representación con signo. La unidad textual de la conversión AFR se corrigió de lambda a AFR;
la fórmula permanece igual y se presenta como equivalente estimado, no objetivo confirmado.

Los tests comprueban ediciones/reexportación de las cinco ROMs, checksum, aislamiento de bytes,
ejes delta y sincronización de tablas. La verificación de navegador con Bertone confirmó 214 mapas,
ECU 0261200987 y 12.75 en la primera celda de Advance High 0x5743; editarla a 13.5 produjo una copia
con cambios únicamente en 0x5743 (47→48) y 0x1F01 (219→220), checksum 2BDC. Ninguna muestra se editó.


## Selección de mapas y codificación (segunda investigación, 2026-12-17)

Se integró `firmware-usage.ts`, que estaba sin conectar a la aplicación. Se validaron longitudes
8051 contra la [tabla oficial de Keil](https://www.keil.com/support/man/docs/is51/is51_opcodes.asp),
resolución directa de cada selector, dimensiones, cambio de codificación y referencias de lookup
en las cinco muestras. `i8051.ts` sólo decodifica longitud y control de flujo; no es un emulador.

El lector de codificación busca registros de seis bytes con dos ternas redundantes, elige el último
registro programado antes del blanco y vota cada terna. En Bertone, el lector en `7A8C` usa el área
CPU `9F48` (archivo `1F48`); el registro vigente empieza en archivo `1F54`: `C0 C0 C0 1E 1E 1E`.
El código de búsqueda en CPU `88EA` y votación en `898A` se contrastó con esa interpretación.
Los valores se copian a RAM indirecta `BA` y `BB`. La interpretación de `BA.1` como transmisión
es una inferencia basada en las variantes BMW M42 E36 manual `801E` y automática `821E`
([tabla de variantes](https://diagnostdata.com/bmw/z3/e36-facelift-2000-2002/remont/coding-and-programming-overview-all-models/dme-variant-codes/dme-variant-codes/)).
En Bertone, `7BB0` selecciona la máscara `CF` o `DF` según ese bit. La lectura de `A040`
en `32E7` aplica XOR `9E` y luego esa máscara. El selector en `6CBD` usa los bits 04 y 06
para escoger los slots 4, 2 o 3. La correspondencia física con P/N y A/C sigue sin validarse.

`transmission.ts` exige dos ternas consistentes y una firma de selección de máscara conocida.
Compara las rutas cambiando solo `BA.1` en una copia. Empareja alternativas exclusivas por
familia y posición cuando la relación es unívoca. En Bertone hay siete pares, algunos con
datos idénticos. El editor cambia las tres copias del primer byte en una sola operación.
La exportación recalcula el checksum, cuyo rango excluye el registro en ambas geometrías.

El análisis propaga constantes de R2, RAM 73–76, ACC y R0 y sigue wrappers, helpers y tablas de
saltos reconocidas. Una pasada explora ambos lados; otra usa la codificación almacenada para
resolver ramas sobre sus bits. Las condiciones sobre señales vivas conservan ambos caminos.
Se validan todos los destinos de listas contra la tabla de punteros y su dimensionalidad antes de
mostrar metadatos. La rutina de lookup de 64K también aparece en `3709`, además de `0400`.

| Muestra | BA / BB | Mapas base con camino de codificación encontrado | Sólo otras ramas recuperadas | Sin selector recuperado |
| --- | --- | --- | --- | --- |
| 318i 175 | 80 / 1E | 92 | 52 | 1 |
| Bertone | C0 / 1E | 97 | 61 | 1 |
| M42 070 | 80 / 1E | 114 | 53 | 1 |
| M43 661 | 82 / 1C | 133 | 76 | 1 |
| M43 982 | 80 / 1E | 118 | 55 | 1 |

Estos números son evidencia de caminos estáticos, **no conteos de mapas ejecutándose**. No se ocultan
ni descartan tablas. La UI usa `Coding path found`, `Other coding branch` y `No selector recovered`,
y permite saltar a tablas con el mismo rol de selector en otra lista. Los ejes heredan la evidencia
de su padre. AFM y limitadores conservan selección no resuelta en este análisis.

### Bertone: tablas que explica la codificación guardada

Todas las direcciones de esta tabla son **de datos** (las que muestra la UI y usa TunerPro):

| Rol del selector (nombre de función todavía estimado) | Camino compatible con C0 / 1E | Ejemplos de otras ramas |
| --- | --- | --- |
| Curvas de inyección RPM × carga, slots 0/1 | 567A / 56E4 | 5356 / 53C0; 541F / 5489; 54E8 / 5552; 55B1 / 561B |
| Curvas de encendido RPM × carga, slots 0/2 | 5A67 / 5AD1 | 5743 / 57AD; 58D5 / 593F |
| Curva RPM llamada Fuel WOT, slot 7 | 532F | 524B / 528F |
| Curva RPM llamada Advance WOT, slot 3 | 52E2 | 51FE / 526D |
| Factor de encendido CTS × IAT, slot 9 | 4DA3 | 4BD5 |
| RPM × IAT de combustible, slot 13 | 4AB5 | 497C |

Cambiar C0 por D0 en una copia de prueba (las tres repeticiones del registro) cambia, por ejemplo,
la lista de corrección de encendido de `40F0` a `40AC`. No se prueba un cambio en una ECU ni se
agrega un editor de codificación. Con D2, el helper de combustible conserva dos listas posibles,
`4197` y `4199`, debido a estado vivo; sería incorrecto elegir una sólo por los bytes de la ROM.

### Condiciones locales recuperadas en Bertone

`map-runtime.ts` sólo muestra estas explicaciones si coinciden todos los bloques de instrucciones
revisados (wrappers, helpers y consumidores). Una modificación en esos bloques elimina la
explicación específica; la heurística de nombres no se convierte en evidencia de activación.

- En `3A8E–3AA8`, `bit45=0`, `bit44=1` y `bit4D=0` llevan al slot 7 (la curva RPM llamada Fuel WOT),
  sin pasar por el helper que escoge las tablas de carga. No se confirmó el significado físico
  de esos bits ni que equivalgan exactamente a mariposa totalmente abierta.
- Con `bit45=0` y (`bit44=0` o `bit4D=1`), se llama al helper `7CB6`, que escoge el banco de curvas
  de combustible. Luego `3A9D–3AA8` compara el valor codificado RAM `40` con la constante de offset 6.
  Slot 0 si RAM40 es mayor; slot 1 si es menor o igual. Con C0, DPTR apunta a `4366`, la constante
  está en `436C` y vale 72. No se transforma automáticamente en un umbral físico de ms.
- En algunas otras ramas de codificación, `7CB6` usa bit `75`, constantes en offsets 7/8 y `@R1`
  para cambiar entre listas con histéresis. La señal de `@R1` no se identificó: **no se la llama
  temperatura** sólo porque hay dos bancos.
- El camino normal de encendido llega por `212A` al helper `7C16` y después `3694–36A2`: slot 0 si
  RAM40 supera la constante de offset 14; slot 2 si es menor o igual. Con C0, la constante en `4374`
  vale 80. Otros estados anteriores evitan este camino.
- Un camino con `bit39=0`, `bit41=0`, `bit45=0`, `bit3B=0`, `bit38=0`, `bit44=1` y `bit4D=0` lleva al
  slot 3 de encendido en `36A2`, salvo el override anterior de bit `4F`. El término se combina con
  corrección térmica y pasa por el helper centrado `3716`; el nombre Advance WOT y la conversión
  de avance absoluto siguen siendo hipótesis.

Son condiciones dentro de rutinas; no se ha cerrado la demostración de todos sus caminos de
entrada, temporizadores o escritores de cada bit. Una referencia a un mapa demuestra un candidato
para esa ruta, no una validación con el motor funcionando.

### Límites del análisis que se muestran en la app

La ROM interna de CPU falta en las muestras de 32K. Se supone que sus helpers no modifican el estado
de lookup; instrucciones, llamadas indirectas o estados fuera del subconjunto seguido pueden
invalidar una conclusión de alcance. También se supone que la codificación leída permanece en RAM;
no se descartan overrides por diagnóstico u otra inicialización. Los presupuestos de análisis,
resúmenes de funciones y ensanchamiento de estados no constituyen una prueba formal de
inalcanzabilidad. Por eso ninguna tabla se declara «sin uso» ni se bloquea su edición por esta razón.

Para reproducir con límites, listas, slots, alternativas y condiciones:

```sh
bun scripts/research-rom.ts tests/fixtures/bertone.bin
bun run test tests/firmware-usage.test.ts tests/i8051.test.ts
```


## Bits de estado y roles (tercera investigación)

Método: seguir qué hace cada rutina con el valor leído y alinear esos consumidores entre las cinco ROMs.
Es lectura de código; **nada se midió en un motor**.

**Bits de estado.** El código que los escribe es idéntico byte a byte en las cinco:

| Bit | Significado | Evidencia |
| --- | --- | --- |
| 45 | mariposa cerrada | RAM 30 (mariposa menos tope aprendido) < umbral RAM 31 |
| 44 | plena carga | RAM 30 ≥ umbral RAM 32 |
| 41 / 40 | arranque / inicialización | se apaga al superar las RPM de fin de arranque |
| 3B / 38 | corte en retención pedido / activo | RPM contra la curva de reanudación |
| 4D | relacionado con lambda; mantiene los mapas de carga parcial a plena carga | trazado en parte |

Con esos bits fijos, las cinco ROMs leen lo mismo: 2x1 en arranque, 8x3/4x3 con mariposa cerrada, 16x1
a plena carga y el par Low/High en carga parcial.

**Suma del avance.** La subrutina (bertone `3716`) hace `ángulo = ángulo − raw + cero`: más raw es más avance.
El producto CTS × IAT × peso se suma al ángulo, es decir, **retarda**.

**Combustible.** El mapa principal multiplica la base por raw/128. Más raw es más rico.

**Roles.** `map-roles.ts` los reconoce por las instrucciones alrededor del `LCALL`. Corrigen errores de la
clasificación por rango:

| ROM | Mapa | Antes | Es |
| --- | --- | --- | --- |
| 982 | `5DC8` | Fuel Low | avance principal de baja carga |
| 982 / 318i | `51E3` / `5248` | Fuel WOT | peso del retardo por temperatura |
| 661 | `5F56`, `6058` | sin nombre | avance principal con aire caliente / normal (interpola por IAT) |
| 661 | `4FFB`, `50FD` | Advance Low / WOT | mapas de emergencia por falla del control de picado |

**Falsos positivos.** El bit 0 del selector coincide con la dimensión detectada en todas las entradas. Sólo
un mapa por ROM no está en ninguna lista, siempre 2x1 CTS con 128/128 (`4835`, `486C`, `4BBE`, `4B4E`, `4A7C`).
En bertone, los 12x7/12x6 planos en 22 (`57F5`, `5860`, `5987`, `59F2`) son relleno de otras codificaciones.

**Limitador de 64K.** El programa llama a la copia `3709` de la rutina de lectura, que no toca el bit 4B.
Ese bit sólo se enciende con RPM y carga altas y sin pulsos en RAM A4 durante un tiempo: el límite más bajo
es una protección por falta de señal de velocidad (muy probable), **no histéresis**. La codificación
guardada (82) elige el bloque `42B5`: 6209 rpm, y 5419 rpm en esa falla.
