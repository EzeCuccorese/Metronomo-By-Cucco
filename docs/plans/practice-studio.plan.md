# Cucco · Estudio de práctica musical

**Plan activo · Fases 6B y 7 integradas en `main` (PR #105–#108) · Fase 8: 8.1–8.8 integradas (PR #110–#118) · Fase 9: 9.1 A–B, 9.2 A–B, 9.3–9.7 integradas (PR #119–#127) · Fase 10: 10.1 y 10.2 en revisión (#128–#129), 10.3 en verificación y 10.4 pendiente · 29 de diciembre de 2026**

La meta es abrir la aplicación con el instrumento en la mano, empezar a tocar enseguida y retomar mañana el mismo ejercicio. El metrónomo sigue disponible sin crear una tarea, elegir una rutina ni iniciar sesión.

## Fase 0 — Diseño y validación de uso

**Decisión de diseño.** Conservar las cuatro pestañas actuales y un solo reproductor. Dar prioridad a dos acciones desde el inicio, tocar libremente y retomar el último ejercicio. Usar el modo escenario como vista de atril. Antes de sumar secciones, probar si el músico encuentra lo que necesita mientras toca.

### Qué comprobamos en la versión actual

El 26/12/2026 se probó la compilación local de `7988b55`. Los directorios `src` y `e2e` coinciden con `origin/main` en `64bbc79`. Estas mediciones describen la interfaz existente, antes de implementar el diseño propuesto.

Playwright ejecutó las pruebas de controles, audio, escenario, transporte, paneles, mezcla y contraste en los proyectos aplicables de Chromium y WebKit de escritorio y perfiles emulados de iPhone, iPad y Pixel. **140 pasaron, 14 se omitieron y ninguna falló.** La sonda de audio mide la señal interna de Web Audio con la salida silenciada.

Para repetir la selección desde la raíz del proyecto:

```sh
E2E_PORT=4391 pnpm exec playwright test 'adaptive-(stage|transport|panels|mixer|contrast)\.spec|audio\.spec|controls\.spec' --workers=4 --reporter=line
```

Además, en Chromium con ajustes iniciales y consejos de bienvenida ocultos, se midió el borde superior de «Iniciar temporizador» en píxeles CSS desde el borde superior de la pantalla, antes de desplazar la vista.

| Pantalla | Pestaña Práctica y Estudio | Acceso del reloj superior | Resultado |
|---|---:|---:|---|
| Celular vertical 390 × 844 | 1308 | 393 | El reloj permite iniciar sin desplazarse. Solo se ven completas dos pestañas al abrir. |
| Celular horizontal 844 × 390 | 1183 | 391 | Incluso en el acceso rápido hay que desplazar el contenido para llegar al botón. |
| Tablet vertical 820 × 1180 | 1182 | 397 | El inicio queda bajo el borde en la pestaña. El acceso rápido sí entra. |
| Escritorio 1440 × 900 | 602 | 381 | Ambos accesos son visibles. |

[Captura del inicio en celular](../screenshots/practice-studio/phone.png) · [Captura del reloj en horizontal](../screenshots/practice-studio/timer-landscape.png)

**Recorrido adicional.** Abrir el reloj, iniciar foco, cerrar el panel, iniciar el metrónomo y pasar por Armonía y Piano, Mezclador, Ritmos y Práctica y Estudio. En los cuatro tamaños el reloj bajó de 25:00 a 24:58, el control siguió indicando «Detener» y la página no desbordó horizontalmente. En otra pasada, al entrar y salir del modo escenario se conservaron ambos estados. Esto comprueba continuidad de los controles. Una interrupción audible durante la navegación requiere una prueba específica.

### Diseño del prototipo y destino en la aplicación

| Superficie | Siempre visible | Al pedir más detalle |
|---|---|---|
| Inicio | Iniciar, BPM, ritmo y reloj con etiqueta «Estudio». Si hay historial, «Retomar» con nombre y tempo. | Biblioteca, vistas, apariencia y edición de patrones. |
| Atril | Pulso, acorde actual destacado, próximo acorde más pequeño, BPM, detener y tiempo restante si hay sesión. | Silenciar clic, percusión o armonía. Editar vuelve al panel correspondiente sin reiniciar la reproducción. |
| Estudio | Ejercicio activo, tiempo restante, iniciar o pausar y pasar al descanso. | Tareas, notas, objetivos e historial. |

- **Celular vertical.** Mantener los controles de reproducción al alcance del pulgar. Hacer visibles los cuatro destinos con nombres cortos y conservar las etiquetas accesibles completas. Evitar una segunda barra fija inferior.
- **Celular horizontal.** Poner tiempo y controles lado a lado. Mantener iniciar y pausar visibles aunque se desplace la lista de tareas.
- **Tablet.** Usar el espacio para leer la progresión desde el atril. Los ajustes se abren al costado y se pueden cerrar sin perder el compás.
- **Escritorio.** Conservar atajos y paneles configurables. Separar la edición del espacio de lectura. Mantener la conexión del piano y MIDI al cambiar de pestaña.
- **Lenguaje visual.** Conservar los temas actuales durante el prototipo. Usar cifras estables, contraste de texto normal de al menos 4,5 a 1 y una sola acción principal destacada por vista. Diferenciar pulso, silencio y selección también por forma o texto.

### Entrega de diseño

[Abrir el prototipo con el servidor local](../prototype/index.html) · [Inicio móvil](../screenshots/practice-studio/home-390x844.png) · [Escritorio](../screenshots/practice-studio/home-1440x900.png) · [Atril](../screenshots/practice-studio/stage-390x844.png) · [Reloj horizontal](../screenshots/practice-studio/focus-landscape.png)

**Cómo probarlo.** En el archivo autónomo Cucco-Fase-0.html, pulsá Iniciar. La demostración abre con zamba a 84 BPM. Para oír únicamente el pulso, elegí Solo clic. Cambiá el tempo, silenciá Percusión y pasá al atril. Editá los cuatro compases sin detener la base. Abrí Estudio, iniciá el foco y cerrá el panel. Al recargar, Retomar recupera la última configuración reproducida cuando el navegador permite almacenamiento local.

**Dirección visual.** Fondo verde oscuro, números claros, verde menta para iniciar, ámbar para el acorde actual y detener. El subrayado y los textos mantienen la distinción sin depender del color. El atril destaca el acorde actual y reduce el siguiente. La vista horizontal ubica el reloj y los botones lado a lado.

| Recorrido | Antes | Prototipo |
|---|---|---|
| Encontrar Estudio en 390 × 844 | Dos pestañas completas visibles | Cuatro accesos visibles |
| Iniciar el reloj en 844 × 390 | El botón del panel empieza bajo la pantalla | Dos toques sin desplazar |
| Volver a tocar después de recargar | Ajustes repartidos entre paneles | Retomar identifica ritmo y tempo |
| Leer y corregir la progresión | El escenario muestra el acorde actual | Actual y siguiente, edición desde el atril |

La prueba independiente y la revisión final cubrieron Chromium y WebKit con audio interno silenciado a la salida. Se verificaron la vuelta al primer acorde en el quinto compás, la edición en reproducción, el cambio de orientación, el cierre del atril, los controles del reloj y la recuperación tras recargar. El vencimiento de foco simulado deja el descanso pausado y la música activa. La parada musical al finalizar la vuelta corresponde a la fase 1.

**Alcance.** El prototipo independiente usa síntesis simplificada, tres bases y siete acordes. Demuestra la interacción. La app mantiene sus temas, biblioteca, piano, MIDI y motor originales. La versión de diseño usa una paleta experimental y cuatro accesos directos. No implementa aún rutinas, sincronización ni cambios en la PWA.

Para reproducir la prueba desde el repo, ejecutar `pnpm exec vite --host 127.0.0.1 --port 4393 --strictPort` y, en otra terminal, `node docs/prototype/check.mjs`. El archivo HTML autónomo incluye los estilos y módulos y se abre directamente sin servidor.

### Validaciones de la fase 0

- [x] Medir el estado inicial, recorrer pestañas y verificar los controles de reproducción y temporizador en navegador.
- [x] Prototipar inicio, atril y estudio en reposo, reproducción y descanso. Comparar con las capturas actuales a los cuatro tamaños de la tabla y en tablet horizontal.
- [x] Desde el inicio, activar el metrónomo en un toque y el Pomodoro en dos, sin desplazamiento. Poder pausar ambos por separado. Verificar áreas táctiles de al menos 44 × 44 px en acciones principales y ausencia de controles tapados.

### Validación personal y equipos físicos pendientes

- [ ] Probar con instrumento en celular y tablet físicos y en computadora. Sin explicar la navegación, pedir iniciar el clic, elegir zamba, cambiar el tempo, silenciar percusión, abrir el reloj y volver al atril. Registrar dispositivo, orientación, toques, errores y cualquier corte. Repetir con el prototipo.
- [ ] Completar el [checklist de audio en iPhone](../checklists/ios-audio.md) en Safari y PWA. En Android verificar también bloqueo, reanudación, interrupciones y reapertura sin red. En escritorio comprobar teclado y, si se dispone de ellos, MIDI y pedal. Registrar por separado resultados con altavoz y Bluetooth.
- [x] El músico aprobó la dirección visual inicial y pidió adaptar el ritmo armónico a la métrica.

Las pruebas físicas y la evaluación de comodidad con instrumento siguen pendientes. La emulación no permite comprobar latencia acústica, lectura a distancia ni facilidad de uso con una mano ocupada.

## Fase 1 — Guardar y retomar un ejercicio

**Implementación local.** El desarrollo continúa en la aplicación React original. El HTML autónomo de la fase 0 se conserva como referencia de diseño. La [biblioteca de ritmos](../screenshots/practice-studio/library-phase-1.png), las imágenes de instrumentos, los editores, el mezclador, el piano, MIDI y los modos de práctica permanecen disponibles. La fase 3 extenderá la propuesta visual a estas herramientas.

1. Abrí **Armonía y Piano**. Elegí grados y duraciones por pulsos o compases. Una zamba en 3/4 admite dos negras de un acorde y una del siguiente. En 6/8 se cuentan dos negras con puntillo y en 12/8, cuatro. Los compases completos se ajustan al cambiar la métrica. Los antiguos medios compases en 3/4 pasan a dos pulsos.
2. Abrí el [reloj de estudio](../screenshots/practice-studio/study-phase-1.png) y elegí **Guardar ejercicio**. Indicá título, notas, BPM cómodo y minutos de foco. **Mis ejercicios → Cargar** detiene la reproducción y aplica el ejercicio con el reloj en pausa. **Actualizar** guarda los cambios de la configuración actual y conserva los tiempos acumulados. **Finalizar** deja de atribuir tiempo al ejercicio.
3. El tiempo del ejercicio suma los intervalos de foco o reproducción sin contar dos veces las coincidencias. «Tocando» mide reproducción de la aplicación, sin escuchar el instrumento. Con la opción de cierre activada, el foco termina al cerrar la progresión, la forma completa o el compás del clic. El fin del descanso no corta la música.
4. En **Vista → Modo escenario** se ven [el acorde actual, el próximo y los canales](../screenshots/practice-studio/stage-phase-1.png). Los ejercicios quedan en el almacenamiento local de este navegador y origen, separados de las tareas y del HTML de prueba.

**Validación.** La compilación y las 723 pruebas de Vitest pasaron. Pasaron 32 pruebas de Playwright seleccionadas de ejercicios, escenario y audio. La prueba de recuperación alterna zamba y rock, borra la progresión activa, recarga y comprueba la restauración de la zamba. El cierre de vuelta se probó con reloj simulado. No se validó con un instrumento físico.

### Alcance previsto

Guardar ritmo y ediciones, tempo, compás, armonía, mezcla, modo de práctica, duración y notas. Conservar tonalidad y función armónica cuando se conozcan, junto con los acordes originales. Versionar los datos y mantener legibles las tareas anteriores. Incorporar al modo escenario el acorde siguiente y silencios rápidos.

Al vencer el foco, ofrecer terminar la vuelta armónica o la forma en curso. Si solo hay clic, terminar el compás. Usar el reloj de audio para programar el cierre. Detener manualmente sigue siendo inmediato. El fin del descanso nunca debe cortar una reproducción retomada. Diferenciar minutos con reproducción activa, tiempo transcurrido y BPM cómodo informado por el músico.

**Prueba de salida.** Guardar una zamba en La menor a 66 BPM, reabrirla tras recargar, subir a 72 y vencer el foco a mitad de una vuelta de cuatro compases. Completar esa vuelta sin atacar la siguiente. Volver mañana y recuperar el ejercicio, el tempo cómodo y los dos tiempos por separado.

## Fase 2 — Organizar el estudio

**Implementación local.** En Rutinas se eligen los días de la semana, la duración y el orden de los bloques. El ciclo de cuartas genera doce bloques desde el ejercicio guardado. El historial permite anotar dificultades, resultado y tempo. La rutina usa el reloj de estudio y guarda el bloque y los segundos pendientes. Se puede repetir, extender cinco minutos, saltar, pausar o finalizar.

**Alcance previsto.** Encadenar ejercicios y descansos en rutinas semanales. Permitir repetir, saltar o extender un bloque, anotar dificultades y consultar evolución por ejercicio. Incorporar transposición por ciclo de cuartas.

**Prueba de salida.** Completar calentamiento, técnica, descanso e improvisación con cambios automáticos de configuración. Interrumpir la rutina y reanudar en el bloque correcto sin duplicar tiempo ni perder notas.

## Fase 3 — Aplicar y refinar el diseño multidispositivo

**Implementación local.** Abrí `/#sala` desde «Sala de práctica». El reproductor, la biblioteca ilustrada, la mezcla y el reloj se comparten con el editor. Con un toque se reproduce o se abre una de las cuatro secciones. El acceso directo al editor original se conserva en `/`. La sala usa Esmeralda y los paneles respetan el tema guardado.

**Alcance previsto.** Extender el diseño elegido en fase 0 a biblioteca, editores, mezclador e historial. Revisar legibilidad, foco de teclado, temas y orientación. Incorporar una pantalla de inicio independiente o nuevas secciones solo si mejoran las tareas medidas.

**Prueba de salida.** Repetir el recorrido de fase 0 y comparar toques, desplazamientos y errores. Cambiar de orientación y de panel sin perder la reproducción, el ejercicio, los ajustes ni la conexión MIDI.

## Fase 4 — Acompañamiento y repertorio

**Implementación local.** En Repertorio se guarda una lista en orden de alta. Cada línea tiene el nombre de una sección, un acorde por compás y entre una y ocho vueltas. Por ejemplo, `A | Am Dm E7 Am | 2`. La zamba combina tres negras con dos negras con puntillo. La bossa nova usa anticipaciones en 4/4. El bajo usa el canal de sintetizador y se puede silenciar sin perder el piano. En el atril se cambia de tema o sección y se transporta por semitonos. El cambio reinicia el fragmento elegido.

**Alcance previsto.** Empezar por un arreglo de folclore argentino y otro de un estilo contrastante. Validar fraseo, bajo, percusión y piano por separado antes de ampliar el catálogo. Incorporar cifrado, secciones, repeticiones, listas de temas y control de ensayo desde el atril.

**Prueba de salida.** Preparar dos temas, transportar uno, repetir una sección, silenciar el instrumento propio y pasar al tema siguiente sin abrir el editor.

## Fase 5 — Continuidad entre dispositivos y herramientas opcionales

**Implementación local.** En Respaldo se exporta un archivo JSON y se combina en el otro dispositivo. Para sincronizar en ambos sentidos, se vuelve a exportar desde el segundo dispositivo y se importa en el primero. Es manual y no requiere cuenta. Incluye ejercicios con sus ajustes, rutinas, historial, repertorio y posición de la rutina. Quedan afuera las preferencias generales, tareas sueltas y grabaciones. Los conflictos de contenido generan versiones separadas con sus referencias. Si solo difieren los contadores se conserva el máximo de cada uno para evitar duplicar intervalos. Esto puede subestimar el total si se practicó por separado en dos dispositivos.

**Herramientas opcionales.** La grabación de melodías de piano existente se conserva. Para evaluar audio con micrófono y afinador falta medir latencia, ruido y precisión en equipos reales. El entrenamiento auditivo y el modo docente quedan para validar con sesiones de uso y clases. No se agregaron permisos ni servicios remotos.

**Alcance previsto.** Priorizar exportación, respaldo y sincronización opcional con resolución de conflictos. Mantener el uso local sin cuenta. Evaluar por separado grabación, afinador, entrenamiento auditivo y herramientas para clases según el uso real.

**Prueba de salida.** Crear un ejercicio en la computadora, practicar sin conexión en el celular y recuperar la sesión en la tablet. Si dos equipos modificaron el ejercicio, conservar ambas versiones hasta resolver la diferencia.

### Validación local de las fases 2 a 5 · 26 de diciembre de 2026

| Fase | Comprobación | Resultado |
|---|---|---|
| 2 | Zamba, descanso y doce tonalidades por cuartas. Pausa, recarga, extensión y salto. | Reanudó el cuarto bloque en Fa. Se escucharon percusión y armonía durante el ejercicio. El nivel eficaz del descanso fue inferior a 0,00004 en escala unitaria. |
| 3 | Sala en 320, 390, 820, 844 y 1440 píxeles de ancho. Rotación, reproducción, apertura de Armonía y vuelta a la sala. | El ancho del contenido de la sala coincidió con el disponible. En celulares pequeños hace falta desplazarse para las acciones secundarias. El transporte siguió activo. |
| 4 | Dos temas de prueba. Subir un semitono, repetir B, silenciar piano y pasar al siguiente desde el atril. | El cifrado pasó de C a C♯. Se escucharon bajo, piano y percusión por separado en los dos estilos. Tras ajustar el balance, los picos de las mezclas mono fueron 0,905 y 0,901 en escala unitaria. |
| 5 | Tres contextos independientes de Chromium. Exportación en escritorio, recarga y práctica sin red en celular, importación en tablet. | Recuperó Fa, bloque 4 de 14, con 54 segundos. Un cambio de tiempo conservó un solo ejercicio. Un archivo con notas modificadas conservó dos versiones. |

La compilación de producción pasó. Vitest ejecutó 735 pruebas en 68 archivos y cubrió el 83,62 % de las líneas. Playwright registró 224 aprobadas, 48 omitidas y cero fallidas. Las omitidas no cuentan como verificadas. Se ejecutaron por separado de los controles estáticos.

Las escuchas corresponden a capturas digitales del motor Web Audio a 44,1 kHz, exportadas a WAV mono a 24 kHz. La mezcla estéreo, la latencia acústica, la conexión MIDI física y el comportamiento al bloquear teléfonos reales quedan pendientes. La prueba MIDI de navegador usa un dispositivo simulado.

## Segunda etapa · Decisiones de diseño

Dos revisiones independientes y dos rondas de contraste sobre el commit `2e63236` señalaron tres riesgos inmediatos. La armonía puede desplazar el patrón rítmico al dividir un compás. Agregar un canal invalida los ejercicios de nueve canales. El clic y los instrumentos llegan por caminos distintos y su suma puede saturar. Los picos observados con señales sintéticas extremas justifican pruebas de estrés. No representan las mezclas normales de las tomas anteriores.

Se conservan la sala, las cuatro pestañas, las imágenes y el acceso directo al metrónomo. Tocar, estudiar, preparar repertorio y consultar el progreso son tareas que se deben poder completar desde la sala. Se medirá el recorrido antes de modificar la navegación. En cada fase se revisarán las pantallas en ambas orientaciones, la señal de cada instrumento y la mezcla, las sesiones existentes, la compilación y las pruebas de regresión. Registrar por separado lo medido por software, lo escuchado en las tomas y lo pendiente con equipos físicos.

## Fase 6 — Motor musical

### 6A · Tiempo, sonido y compatibilidad · Integrada en `main` (PR #104)

- Calcular los ataques respecto del inicio del compás. Cada acorde conserva la posición y duración en pulsos. Recortar el patrón en los límites del acorde. Probar zamba en 3/4 con 2+1 y 1+2, bossa en 4/4 con 2+2, acordes de varios compases y cambios de métrica. En compases sin arreglo compatible ofrecer un acompañamiento neutro.
- Dar al bajo una voz sintetizada y un canal propio con volumen, panorama, silencio, solo y medidor. Migrar mezclas, ejercicios y copias de nueve canales antes de validar o comparar versiones. Respetar los ajustes del antiguo canal que hacía de bajo y mantener el teclado independiente.
- Proteger la suma de clic y banda tras la ecualización. Comparar sus ataques por canal a 44,1 y 48 kHz, donde el navegador lo admita. Objetivos de prueba digital de pico absoluto máximo de 0,98 y desfase de ataques inferior a 2 ms. Verificar también silencio, colas, ruido, bombeo y pérdida de transientes. Evitar compresión con anticipación en una sola ruta.
- Inventariar origen, atribución, modificaciones y licencia de cada sonido. El piano tiene créditos. Falta confirmar la procedencia de las 19 muestras de percusión. Marcar lo desconocido y evitar atribuciones supuestas.

**Verificación de 6A · 27 de diciembre de 2026.** En la prueba del motor a 120 BPM, la zamba 2+1 conservó los ataques del bajo en 0,05, 0,55 y 1,05 s. Al pedir el cierre de vuelta y encolar un cambio de métrica, terminó en 1,55 s sin iniciar el siguiente compás. Tras un atraso del reloj hasta 0,90 s, el ataque pendiente y el indicador coincidieron a 1,05 s. Las pruebas digitales de impulsos en Chromium y WebKit a 44,1 y 48 kHz midieron cero muestras de diferencia entre clic y banda y un pico de 0,979 por canal bajo estrés. La protección mide picos por muestra y no estima picos entre muestras.

Las mezclas estéreo de zamba y bossa se escucharon desde capturas de la app a 44,1 kHz, con picos de 0,927 y 0,935. En Chromium se verificaron el panorama y el aislamiento del bajo. Un respaldo anterior de nueve canales se recuperó sin duplicar el ejercicio al invertir las claves del JSON. El [inventario de audio](../../public/audio/SOURCES.json) registra 17 muestras de piano acreditadas y 19 de percusión sin licencia confirmada. Se mantienen pendientes la latencia acústica y la evaluación en equipos físicos.

La compilación de producción y los controles estáticos pasaron. Vitest aprobó 820 pruebas. Playwright aprobó 228 y omitió 50 en macOS. La revisión independiente cerró los cinco fallos iniciales y detectó dos adicionales de sincronización. Las pruebas de regresión y la repetición de la sonda del motor comprobaron las últimas dos correcciones.

### 6B · Interpretación y pruebas · Integrada en `main` (PR #105)

Introducir variaciones reproducibles con semilla, densidad y articulación, con controles opcionales. Separar el azar de la interpretación del que decide los silencios de estudio. El clic mantiene su instante exacto. Validar con repeticiones idénticas, cambios de tempo y pruebas largas sin deriva. Sumar cortes, entradas, finales y variaciones por vuelta. Para ampliar timbres de bajo, piano y guitarra se requieren muestras con procedencia y permisos verificables o síntesis propia. Medir el peso y la memoria antes de incluirlas en la caché sin conexión.

**Resumen de 6B · 27 de diciembre de 2026.** La implementación está integrada en `main` mediante PR #105. Se incorporaron ajustes opcionales de interpretación reproducible (semilla, humanización, densidad, articulación y variación) y fraseo (`intro`, cortes cada 4 u 8 compases y final), conservando el clic exacto y el comportamiento por defecto. En `PolyphonicSynth`, el recorte usa la duración original para los offsets y `effectiveDuration` para cortar colas sin comprimir los ataques en `quarters`, `offbeats`, `arpeggio_8`, `zamba_base` y `pad`.

- **Decisiones de comportamiento.** El cambio de tempo se difiere al final del compás únicamente cuando ese compás tiene un corte o un final ya programado. Sin corte ni final, el tempo cambia de inmediato. Un pedido de cierre tardío, cuando el último compás ya está programado, completa el compás entero sin aplicar un final parcial.
- **Verificación local.** Vitest aprobó **921 pruebas en 80 archivos** con **86,28 % de cobertura de líneas** y Playwright aprobó **228 pruebas** y omitió **50 en macOS**, además de compilación de producción, lint y controles de diseño en verde. Las pruebas del repositorio (`PolyphonicSynth.test.ts`, `bandGrid.test.ts`, `pianoAccompaniment.test.ts`, `performanceSettings.test.ts`, `arrangementCues.test.ts`, `Scheduler.test.ts` y `useExercises.test.ts`) cubren interpretación por compás, cortes y finales sin comprimir el ritmo, reloj simulado de 31 minutos, control de transición y compatibilidad de ejercicios con y sin `cues` por defecto.
- **Comprobación en navegadores.** En Chromium y WebKit se verificó que los ataques de negras, contratiempos, arpegio, base de zamba y colchón sostienen su posición sobre el pulso antes de un corte y en un final, que un cierre temprano corta a la vez percusión, bajo y piano mientras uno tardío cierra el compás completo, y que los cambios a 60 y 240 BPM esperan al cierre solo cuando hay un corte o final programado. También se escuchó la captura de Patio con entrada y corte y se revisaron vista y accesibilidad (`axe`) en 320, 390, 844 y 1440 px.
- **Pendientes.** Verificación final independiente, pruebas en equipos reales (altavoz, Bluetooth, bloqueo y MIDI físico), nuevos timbres verificables de bajo/piano/guitarra y agrupaciones irregulares.

**Salida.** Comparar la misma progresión con distintas divisiones del compás. Deben coincidir los ataques rítmicos previstos. Escuchar pistas y mezcla estéreo y comprobar que un respaldo anterior se puede importar dos veces sin pérdidas ni duplicados.

## Fase 7 — Biblioteca visual de estilos

Distinguir una base de percusión de un arreglo con acompañamiento. Revisar primero los 20 patrones existentes y sus imágenes. Incorporar por tandas folclore argentino, jazz, música brasileña y latina, rock, pop, funk, blues, reggae, tango, milonga y candombe. Cada ficha indica métrica, agrupación, tempo sugerido, instrumentos y variantes. Definir explícitamente las agrupaciones irregulares, por ejemplo 2+2+3 y 3+2+2.

**Estado integrado · 29 de diciembre de 2026.** Los PR #106, #107 y #108 están integrados en `main`, donde el catálogo reúne 27 fichas: los 20 patrones anteriores, cinco ejercicios de estudio (`jazz_swing`, `pop_straight`, `funk_sixteenths`, `reggae_one_drop`, `tango_marcato`) y los dos de 7/8 (`seven_223` 2+2+3 y `seven_322` 3+2+2), reutilizando portadas existentes. La continuidad del Pad quedó comprobada digitalmente para ambas agrupaciones de 7/8; esto no sustituye una revisión profesional.

Siguen pendientes la revisión profesional del Pad, la evaluación de uso con músicos, las pruebas en dispositivos físicos y la revisión de agrupaciones irregulares con intérpretes, además de confirmar la procedencia y licencias de imágenes y muestras. Las portadas reutilizadas de los ejercicios de estudio y de 7/8 son provisionales.

**Salida.** Encontrar un estilo desde el celular, escuchar una vuelta, cambiar de variante a compás y volver a la mezcla anterior. Probar la biblioteca sin red y revisar el fraseo con músicos antes de calificar un arreglo como representativo.

## Fase 8 — Laboratorio de armonía · 8.1–8.8 integradas (#110–#118)

Unificar grados y cifrado, tonalidad, inversiones, conducción de voces, tensiones, sustituciones, intercambio modal y dominantes secundarios. Agregar ciclos de quintas y terceras, ejercicios aleatorios con restricciones, diapasón junto al piano y opción de ocultar el acorde siguiente.

**Entregas integradas en `main`.** El historial de `main` incluye los merges de #110–#118. #117 oculta el próximo acorde durante la práctica y #118 integra armonía, piano y diapasón por compás.

1. **8.1–8.2 · Modelo, inversiones y conducción (PR #110).** `voicing` representa función, cifrado, intervalos, bajo e inversión. Se puede elegir inversión y activar conducción opcional (`leading`): desactivada respeta las notas exactas y su orden; activada mantiene el bajo seleccionado y conduce las voces superiores por notas comunes y registro. Los pasos sin `voicing` conservan el comportamiento previo. En `band_zamba` y `band_bossa` el bajo alternado usa la quinta real de `voicing.root` (o la raíz si no hay quinta justa); en 7/8 usa el patrón neutral por pulso.
2. **8.3a · Tensiones diatónicas (9, 11, 13; PR #111).** `voicing.extensions` es opcional, ascendente y sin repetidos; requiere séptimas y se omite si queda vacío. El cifrado expresa el intervalo real (`b9`, `#11`, `b13`, etc.) sin implicar extensiones omitidas.
3. **8.3b · Dominantes secundarios y sustituciones tritonales (PR #112).** `voicing.applied` expresa `V7/x` y `subV7/x` hacia grados diatónicos no disminuidos, requiere séptima y conserva la función dominante, la escritura enarmónica, inversiones, tensiones y transposición.
4. **8.3c · Intercambio modal (PR #113).** `voicing.borrowed` representa acordes prestados de modos paralelos curados y es mutuamente excluyente con `applied`:
   - Desde `mayor`: `menor`, `frigio`, `lidio`, `mixolidio`.
   - Desde `menor` (`natural`, `armónica`, `melódica`): `mayor`, `dórico`, `frigio`, `lidio`.
   - Desde otros modos (`dórico`, `frigio`, `lidio`, `mixolidio`, `locrio`): `mayor`, `menor`.
   - **Ejemplo musical (Do mayor):** en **Función > Intercambio modal > Modo prestado**, elegí `Menor (Natural)` y agregá **iv** (`Fm` / `Fm7`) para una cadencia `C → Fm → C`. **V7/ii** (`A7`) prepara `Dm` y **subV7/V** (`Ab7`) resuelve por semitono descendente hacia `G`; las tensiones (`9`, `11`, `13`) agregan color sobre el acorde con séptima (`Dm9`, `Dm7(11)`, `Fm7(9)`).
5. **8.4 · Ciclos de quintas y terceras (PR #114).** El picker permite elegir quintas o terceras mayores/menores, sentido ascendente o descendente, inspeccionar la vista previa y agregar los acordes.
6. **8.5 · Ejercicios aleatorios restringidos (PR #115).** El usuario puede configurar semilla, longitud, grados admitidos y evitar repetidos; la vista previa muestra la secuencia antes de agregarla.
7. **8.6 · Diapasón junto al piano (PR #116).** El diapasón de guitarra en afinación estándar se abre desde `Piano`; comparte las notas del acorde y la raíz resaltada y permite tocar posiciones cuerda/traste.

**Evidencia offline de 8.8 · 29 de diciembre de 2026.** Una sonda temporal en Chromium headless a través del servidor de desarrollo 4394 usó exclusivamente `OfflineAudioContext` de 48 kHz, en memoria; bloqueó el constructor `AudioContext` antes de cargar y observó cero intentos de crearlo. Con los acordes del test de integración —Imaj7 en primera inversión (`E4 G4 B4 C5`) y V7 en segunda (`D5 F5 G5 B5`)—, duración de un compás por acorde (`durationUnits: 2`, sin `pulses`) y dos vueltas, Scheduler agendó en orden Imaj7–V7–Imaj7–V7 en Pad y `band_bossa`. Los tiempos esperados/agendados fueron 0,05/2,05/4,05/6,05 s en 4/4; 0,05/1,55/3,05/4,55 s en 6/8; y 0,05/1,80/3,55/5,30 s en 7/8 con 2+2+3 y 3+2+2. `band_bossa` tocó E2 (MIDI 40), D2 (MIDI 38), E2 y D2 en las cuatro entradas; Pad no usa una voz `BassVoice` separada y conservó E4/D5 como notas más graves de esos voicings. Los máximos PCM medidos dentro de ventanas de 120 ms quedaron entre 0,5 y 13,4 ms después de cada marca esperada; los ocho renders fueron finitos. Esto acredita agendado y render digital, no una escucha humana, salida física, latencia acústica ni validación en dispositivos.

**Salida.** Transportar una progresión a doce tonalidades conservando función, bajo e intervalos. Comparar las notas de piano, diapasón y reproducción en métricas simples, compuestas e irregulares.

## Fase 9 — Repertorio y ensayo · 9.1–9.7 integradas en `main` (#119–#127)

**Alcance completo.** Editar compases y secciones en una línea temporal común; conservar repeticiones y agregar primera/segunda casilla, introducción y coda; seleccionar loops inclusivos por rango de compases; programar aumento de BPM; ordenar la lista de temas; importar MIDI y MusicXML del usuario con avisos de compatibilidad; guardar PDFs locales en IndexedDB; y avanzar/retroceder con teclado o pedal MIDI, con una validación física aparte de pedales Bluetooth. La salida de fase seguirá siendo recorrer un tema con casillas y coda, ensayar un rango con aumento de tempo y pasar al siguiente tema desde el atril sin perder lugar ni partitura.

**Ya disponible, no duplicar en estas entregas.** Hay una lista de temas persistida y selección/carga, tempo por tema y ajuste manual, transposición, recorrido de tema o sección, y repeticiones simples de 1–8 vueltas por sección. La importación existente es respaldo JSON. El loop de melodía del piano es independiente del rango de compases del tema. Ninguno de estos puntos cubre por sí solo el recorrido estructural completo, un loop A–B de compases, orden manual de lista, una rampa de tempo, MIDI/MusicXML o PDF por tema.

**Entregas integradas en `main`.** El historial de `main` incluye #119 (loop A–B inclusivo por rango de compases), #120 (orden manual de la lista de temas), #121 (rampas de tempo por tema), #122 (pausa al final del compás), #123 (recorrido estructural) y #124 (importación MIDI). El inventario que guía estos cortes está en `/tmp/cc9-inventario.md`; conserva todo el alcance de fase.

1. **9.1 A · Loop A–B por rango (integrada, PR #119).** Seleccionar compases inicial y final inclusivos sobre el tema cargado; al terminar el final, volver al inicio sin interferir con las repeticiones simples existentes.
2. **9.1 B · Ordenar la lista de temas (integrada, PR #120).** Mover temas en la lista y conservar el orden y la selección al recargar.
3. **9.2 A · Rampa de tempo (integrada, PR #121).** Guardar rampas de tempo por tema.
4. **9.2 B · Pausa al final del compás (integrada, PR #122).** El ensayo pausa 18 ms antes de la frontera y retoma la rampa al continuar. La medición offline no encontró un clic filtrado. La suite local pasó 1227 pruebas unitarias, incluidas las de importación.
5. **9.3 · Recorrido estructural (integrada, PR #123).** El editor y compilador resuelven secciones, repeticiones, primera y segunda casilla, introducción y coda en una línea reproducible con mapa al compás fuente. Las pruebas versionadas cubren la compilación de introducción, cuerpos y casillas, varios grupos de casillas, loops aislados y el límite de 512 compases. La prueba de navegación cubre orden, vuelta y selección por ID estable. La validación con músicos sigue pendiente.
6. **9.4 · Importación MIDI (integrada, PR #124).** Los archivos admitidos se convierten en borrador editable y no reemplazan el tema antes de confirmar. El parser y conversor registran avisos para eventos omitidos o aproximados. Las pruebas cubren SMF 0, metadatos y notas, running status, orden global, firmas y límites inválidos, borradores 4/4 y 6/8, marcadores no reconocidos y entrada malformada. La suite local pasó 1227 pruebas unitarias, incluidas las de importación.
7. **9.5 · Importación MusicXML (integrada, PR #125).** Importa una parte elegida por vez y convierte compases, cifrados, tempo inicial y algunas repeticiones a un borrador con avisos y confirmación antes de aplicar. Admite MusicXML `score-partwise` sin compresión MXL, hasta 2 MiB, 64 partes y 512 compases por parte. Solo conserva 4/4 o 6/8 inicial, el primer cifrado de cada compás y un tempo inicial. Omite notas, duraciones, voces, inversiones y articulaciones. Las formas no admitidas se linealizan con aviso. La suite local incluye pruebas de lectura de archivo, partes, acordes, métricas, forma e inválidos. La integración quedó aprobada en Chromium y WebKit.
8. **9.6 · PDF local (integrada en `main`, PR #126).** Los adjuntos se guardan por tema en IndexedDB y se pueden reemplazar o borrar. Las pruebas en Chromium cubrieron el visor normal y en pantalla completa, cambio de imagen, página 2, descarga y retorno al atril activo. Una prueba offline con CSP de producción y service worker comprobó la disponibilidad del visor. El respaldo conserva v1 sin PDFs y usa v2 al incluirlos. La ida y vuelta se probó con bytes PDF sintéticos, además de firma inválida, límites, restauración y escala. La prueba en móvil físico sigue pendiente.
9. **9.7 · Pedal para avanzar y retroceder (integrada en `main`, PR #127).** CC64 queda reservado para sustain. La navegación admite asignación por CC o nota y selección de canal. En Chromium con MIDI simulado se comprobaron solapamientos, navegación con el panel oculto, rebote y desconexión. La reproducción y llegada al extremo del recorrido se verificaron con Scheduler simulado. La validación con hardware físico sigue pendiente.

## Fase 10 — Seguimiento del estudio · 10.1 y 10.2 en revisión (#128–#129) · 10.3 en verificación · 10.4 pendiente

Registrar sesiones terminadas como eventos con identificador propio, ejercicio, tiempo, BPM y autoevaluación. Mantener el historial al editar ejercicios. Distinguir tiempo de reproducción, tiempo de foco y desempeño medido.

1. **10.1 · Historial y tiempos (en revisión, PR #128).** Conserva sesiones como eventos identificables y separa reproducción, foco y desempeño. **Criterio de salida:** al editar un ejercicio se mantiene el historial, los tiempos no se duplican y cada sesión conserva su ejercicio y BPM.
2. **10.2 · Respaldo y combinación (en revisión, PR #129).** La verificación simulada cubre seis registros en secuencia A–B–A y recuperación con cuota. **Criterio de salida:** importar o combinar preserva sesiones y tiempos sin pérdidas ni duplicados y respeta la cuota al recuperar.
3. **10.3 · Objetivos semanales (en verificación).** **Criterio de salida:** el avance semanal se calcula desde sesiones identificables, se conserva al recargar y refleja cambios de semana sin contar dos veces los registros.
4. **10.4 · Repaso (pendiente).** Definir y verificar el repaso espaciado y sus sugerencias explicables. **Criterio de salida:** cada sugerencia identifica las sesiones que la justifican y puede omitirse sin alterar el historial.

La recuperación, la cuota y los objetivos probados por simulación no validan sincronización entre dispositivos ni comportamiento físico. La fase no se considera validada para uso distribuido hasta completar pruebas reales de continuidad y combinación.

**Salida de fase.** Completar una rutina con pausas, recargar y combinar dos dispositivos. Verificar duraciones y ausencia de duplicados. Cada recomendación debe indicar los registros que la motivan.

## Fase 11 — Escucha y entrenamiento

Empezar por ejercicios de intervalos, acordes, dictado y respuesta con material original y evaluación MIDI. Añadir afinador, grabación y medición de ataques por micrófono con permiso explícito y procesamiento local. La política de permisos actual bloquea el micrófono. Ajustarla únicamente para el propio origen cuando se implemente esa función. Ofrecer calibración, borrado y uso sin permiso.

**Salida.** Probar señales conocidas, silencio, ruido, permisos denegados e interrupciones. Medir error de afinación y tiempo. Validar físicamente la respuesta antes de ofrecer una evaluación instrumental.

## Fase 12 — Continuidad y distribución

Mantener uso local y respaldo manual. Incorporar sincronización automática optativa con cola sin red, resolución de conflictos y recuperación ante cortes. Definir proveedor, costos, privacidad y borrado antes de activar servicios externos. Revisar instalación, favoritos, atril, actualizaciones, consumo de batería y latencia.

**Salida.** Editar sin conexión en dos equipos, reconectar y resolver ambas copias sin perder sesiones. Ensayar una actualización durante la reproducción. Registrar resultados de accesibilidad, imágenes, audio estéreo y dispositivos físicos antes de distribuir.
