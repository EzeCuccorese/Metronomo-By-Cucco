# Fase 7 · Auditoría de portadas locales

**Fecha:** 27-12-2026 · **Alcance:** asociaciones de los 20 presets actuales, archivos WebP locales, peso, dimensiones, evidencia de procedencia disponible en el repositorio y lectura offline en Chromium. No se modificaron la app, `dist` ni imágenes.

## Resultado

Los 20 presets apuntan a 12 rutas locales: 11 portadas de género y la imagen del metrónomo. Las 12 existen, se decodifican online y offline y suman **2.121.868 bytes** (2,02 MiB) en los archivos fuente. El service worker del preview de producción quedó activo y controló una recarga offline. Se abrió la biblioteca y se midió señal digital distinta de cero en la salida de audio al iniciar Rock Estándar.

La prueba valida disponibilidad y decodificación; no acredita autoría, licencia, permiso de redistribución ni representatividad musical. La lectura visual es una revisión editorial preliminar, no una evaluación de músicos.

## Asociaciones auditadas

El orden e IDs se toman de `PRESET_PATTERN_ORDER` en `src/rhythms/patterns/index.ts`; nombre y ruta, de los módulos bajo `src/rhythms/patterns/`. Las rutas son públicas y locales.

| ID | Preset | Portada | Tamaño | Dimensiones | Nota de asociación visual |
|---|---|---|---:|---:|---|
| `rock_basic` | Rock Estándar | `public/genres/genre_rock.webp` | 165.332 B | 1264×848 | Batería y guitarras en escenario; relación clara. |
| `blues_shuffle` | Blues Shuffle | `public/genres/genre_blues.webp` | 140.058 B | 1264×848 | Bar de blues, guitarra y micrófono; relación clara. |
| `samba` | Samba Brasilera | `public/genres/genre_samba.webp` | 221.310 B | 1264×848 | Desfile/carnaval brasileño y percusión; relación visual clara. |
| `chacarera` | Chacarera | `public/genres/genre_chacarera.webp` | 162.590 B | 1264×848 | Pareja de baile folclórico; asociación plausible, origen/vestuario no acreditados. |
| `chacarera_trunca` | Chacarera Trunca | `public/genres/genre_chacarera.webp` | 162.590 B | 1264×848 | Comparte imagen con chacarera; útil para familia, no distingue variante. |
| `zamba` | Zamba | `public/genres/genre_zamba.webp` | 165.138 B | 1264×848 | Escena de baile folclórico con vestimenta blanca; la imagen parece evocar una tradición colombiana, asociación argentina dudosa. |
| `gato` | Gato Norteño | `public/genres/genre_chacarera.webp` | 162.590 B | 1264×848 | Reutiliza la pareja de chacarera; visualmente genérica y sin rasgo propio de gato/norteño verificable. |
| `chamame` | Chamamé | `public/genres/genre_chamame.webp` | 199.168 B | 1264×848 | Acordeón junto al río; plausible, pero no prueba región o género. |
| `salsa_clave_3_2` | Salsa Clave 3-2 | `public/genres/genre_salsa.webp` | 200.850 B | 1264×848 | Congas y metales; plausible para salsa, la imagen no marca orientación 3-2. |
| `cumbia` | Cumbia | `public/genres/genre_cumbia.webp` | 278.140 B | 1200×896 | Cartel explícito “Cumbia Festival” y baile; el texto visible señala Colombia, aunque el preset no especifica variante regional. |
| `salsa_clave_2_3` | Salsa Clave 2-3 | `public/genres/genre_salsa.webp` | 200.850 B | 1264×848 | Comparte portada con 3-2; no diferencia la variante. |
| `milonga_pampeana` | Milonga Pampeana | `public/genres/genre_milonga.webp` | 221.958 B | 1264×848 | Baile en una milonga de Buenos Aires, con referencia textual a tango; plausible para milonga, pero urbana frente a “pampeana”. |
| `bossa_nova` | Bossa Nova | `public/genres/genre_bossa.webp` | 197.566 B | 1264×848 | Guitarra y playa de Río; relación clara. |
| `malambo` | Malambo | `public/genres/genre_malambo.webp` | 122.898 B | 1264×848 | Bailarín con boleadoras; relación clara. |
| `vidala` | Vidala | `public/genres/genre_milonga.webp` | 221.958 B | 1264×848 | Reutiliza una pareja de tango/milonga; asociación dudosa. |
| `chaya` | Chaya | `public/genres/genre_chacarera.webp` | 162.590 B | 1264×848 | Reutiliza la imagen de chacarera; no muestra señal distintiva de chaya. |
| `candombe` | Candombe | `public/genres/genre_samba.webp` | 221.310 B | 1264×848 | Reutiliza carnaval brasileño; asociación especialmente dudosa para una tradición afrouruguaya. |
| `huayno` | Huayno | `public/genres/genre_chacarera.webp` | 162.590 B | 1264×848 | Reutiliza la pareja de chacarera; asociación andina no demostrada por la imagen. |
| `tresDosTres` | 3-3-2 | `public/genres/genre_milonga.webp` | 221.958 B | 1264×848 | Reutiliza baile de milonga aunque 3-3-2 describe acento, no género. Asociación semántica dudosa. |
| `metronome_4_4` | Metronome (4/4) | `public/instruments/click.webp` | 46.860 B | 1024×1024 | Metrónomo mecánico; relación clara. |

Los tamaños corresponden a los bytes exactos del archivo local, no al tamaño comprimido por HTTP. Hay 11 rutas `genres` (2.075.008 B) y una ruta `instruments` (46.860 B). La tabla repite tamaño y dimensiones cuando varios presets apuntan al mismo archivo.

## Procedencia y permisos

- **Comprobado en repo:** los archivos están versionados; `git log -- public/genres public/instruments/click.webp` muestra una incorporación de imágenes y una actualización de zamba/cumbia en julio de 2026, además de la conversión a WebP. `docs/plans/buscar-imagenes-instrumentos.plan.md` enumera diez nombres de portadas y sus usos previstos.
- **No encontrado en los archivos revisados:** autor/a, URL o fuente original, licencia, permiso de uso, crédito, fecha de creación y si hubo generación, edición o derivación. El historial Git prueba cambios en el repositorio, no derechos ni autoría.
- **Estado por archivo:** procedencia y permiso **sin confirmar** para las 11 portadas de género y para `click.webp`. No asignarles licencia ni crédito por inferencia; resolverlo antes de una redistribución con atribuciones o de afirmar que son material propio.

## Pruebas visuales y offline

La prueba permanente de service worker vive en [`e2e/pwa-sw.spec.ts`](../../e2e/pwa-sw.spec.ts). Se reproduce con:

```sh
pnpm exec playwright test e2e/pwa-sw.spec.ts --project=pwa-service-worker --grep "opens all style covers"
```

La configuración de Playwright ejecuta el build de producción y levanta el preview si no encuentra uno activo. El caso instala y controla el service worker con red, selecciona Metrónomo por el selector y verifica el ID `metronome_4_4` sin abrir la biblioteca online. Luego corta la red, recarga, abre la biblioteca por primera vez offline y fuerza la decodificación de sus 20 portadas. Selecciona Rock desde `genre-card-rock_basic`, verifica el ID activo `rock_basic`, silencia el canal `click` y mide salida digital de la base con el `AudioProbe` común. La expectativa usa el umbral compartido `AUDIBLE`; los picos RMS dependen del navegador y la ejecución, así que no son valores de referencia fijos. `context.setOffline(true)` corta la red solo para el contexto Chromium.

En 320×568, 390×844, 844×390 y 1440×900 se decodificaron 20/20 portadas; `document.scrollWidth` y el ancho desplazable del contenido de la biblioteca coincidieron con el viewport, sin overflow horizontal. La búsqueda por teclado de `batucada` devolvió un resultado (Samba Brasilera), que se activó con Enter. Axe no reportó violaciones en esta ejecución.

## Límites pendientes de fase 7

1. Confirmar procedencia y licencia por cada archivo con evidencia verificable.
2. Reemplazar o aprobar con revisión editorial las asociaciones dudosas anotadas, en especial vidala, candombe, huayno y 3-3-2; decidir si las variantes deben compartir portada o distinguirse.
3. Revisar las asociaciones con músicos antes de llamar representativo al catálogo.
4. Esta pasada verifica imágenes y una base con señal de salida; no prueba el recorrido móvil, cambio de variante en el límite de compás, restauración de mezcla ni evaluación musical.
