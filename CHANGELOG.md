# Changelog

## 1.2.0 - 2026-12-30

### Features
- add guided study review
- fijar metas semanales y consultar el avance por ejercicio
- combinar historiales y proteger los registros dañados antes de reparar
- registrar sesiones de estudio con tiempos de foco y reproducción
- navegar el repertorio con un pedal MIDI configurable
- guardar y consultar partituras PDF locales por tema
- importar MusicXML por parte con cifrado y repeticiones
- importar archivos MIDI locales como borradores de repertorio
- recorrer introducción, casillas y coda en el repertorio
- pausar el ensayo al terminar el compás y retomar la rampa
- guardar rampas de tempo por tema en el repertorio
- reorder songs while preserving the active rehearsal
- rehearse an inclusive bar range from the music stand
- let musicians hide upcoming chords in practice and stage views
- add optional guitar fretboard alongside piano
- generate reproducible harmony exercises with loop constraints
- preview and append cycles of fifths and thirds
- borrow chords from parallel modes in the harmony editor
- add secondary dominants and tritone substitutions to harmony practice
- add diatonic tensions and balance extended chord voicings
- coordinate chord inversions and voice leading across editor, piano and accompaniment
- model diatonic inversions and transpose progressions across all keys
- align 7/8 accents, chord timing and practice controls with beat groups
- add five percussion studies and honor snare and cymbal articulations
- search the visual style library and show saved rhythm edits
- coordinate band intros, breaks and endings with the musical pulse
- add reproducible band performance and preserve practice silences
- alinea la banda al compás y separa el bajo en la mezcla
- integra sala de práctica, rutinas, repertorio y respaldo

### Fixes
- refresh weekly study progress when returning
- evitar reactivar ejercicios al volver al ritmo anterior
- ampliar el espacio de lectura del PDF en pantallas apaisadas
- anunciar cambios del recorrido a lectores de pantalla
- keep chords and transport visible on short landscape screens
- keep the bar range readable on narrow screens
- exclude hidden chord placeholders from screen reader output
- preserve queued rhythm changes across delayed playback updates
- preserve guide click settings across linked rhythm variants
- preserve seeded timbre when humanization reorders attacks
- preserve take timing, melody playback and percussion variation across tempo changes
- reschedule dense percussion at tempo changes and verify stereo attacks
- reschedule pending accompaniment when tempo changes before a downbeat
- preserve requested tempo and downbeat across scheduled breaks

## 1.1.0 - 2026-12-26

### Features
- mejoras de audio y UI, workflows de CI y actualización de dependencias (#84)

## 1.0.1 - 2026-10-20

### Fixes
- Refresh lockfiles after the version bump.

## 1.0.0 - 2026-10-20

### Features
- Single project version with PR-based releases (#65).
- Tips de primer uso (U10) [apilado sobre #59].
- Modo escenario / atril (U7) [apilado sobre #57].
- Canales en uso, Solo y vista compacta (U6) [apilado sobre #56].
- Transporte fijo y modo bolsillo (U3/U8) [apilado sobre #54].
- Menú Vista con presets por actividad (U2) [apilado sobre #53].
- Paneles plegables y ocultables (U1).
- Modo escenario en el registro de atajos (F) y en la paleta.
- Comandos de Vista en la paleta (presets y paneles).
- Tres tips de primer uso con Snackbar de MUI.
- Distribución tracker de 2 filas y etiquetas según el layout del teclado.
- Entrada MIDI nativa (Chrome/Android) con avisos donde no existe.
- Paleta de comandos ⌘K / Ctrl+K con cmdk.
- Modo escenario / atril con pulso gigante.
- Teclado PC descubrible, velocidad C/V y pedal de sustain.
- Registro único de atajos, hoja de ayuda (?) y tooltips derivados.
- Canales en uso, Solo y filas compactas horizontales.
- Barra de transporte fija y modo bolsillo.
- Two-row tracker layout and layout-aware key labels.
- Menu Vista con presets por actividad.
- Paneles plegables y ocultables con estado persistido.
- Native Web MIDI input with device selector, shared sustain and unavailable notices.
- Command palette (Cmd/Ctrl+K) over the shortcut registry with cmdk.

### Fixes
- Base the next version on the last release commit.
- Tips sin listeners cuando ya se vieron todos; viewport robusto en el e2e.
- Modo escenario monta su contenido solo abierto, acota el pulso y pide pantalla completa en el gesto.
- La fila de estado conserva su alto para que nada salte al ocultar el chip.
- Nombre del validador y melodia vacia no cuenta como uso del piano.
- Barra compacta con ref al encabezado y mejoras de accesibilidad del boton de tempo.
- Menu Vista sin listas anidadas y lectura de storage protegida.
- Plegar solo con id y limpiar oyentes de claves persistidas.
- Guard overlapping connect(), fall back to event.target, disable empty selector.
- Ctrl+K toggles, accept 'bpm' suffix, search by key, simpler grouping.
- Release held keys and pedal on Esc, collapse the band margin on touch.
- Derive octave codes by value, warn on duplicate handler ids, fix indentation.

