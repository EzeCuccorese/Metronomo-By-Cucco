import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { getGroupCount } from '../rhythms/meter';
import type { RhythmPattern } from '../rhythms/RhythmPatterns';
import { usePlayback } from '../state/PlaybackContext';
import type { WorkspaceTabId } from '../state/workspaceTabs';
import type { MixerApi } from '../hooks/useMixer';
import { harmonyGrid } from '../theory/harmonicRhythm';
import { symbolForStep } from '../theory/chordVoicing';
import type { ExerciseLibrary } from '../hooks/useExercises';
import { getRhythmGroupIndexAtStep } from './rhythmGroupIndex';
import { useShowUpcomingChord } from '../hooks/useHarmonyPresentation';
import './room.css';

interface Props {
    title?: string;
    pattern: RhythmPattern;
    library: ExerciseLibrary;
    mixer: MixerApi;
    playing: boolean;
    locked: boolean;
    toggle: () => void;
    nudge: (delta: number) => void;
    tap: () => void;
    stage: () => void;
    browse: () => void;
    edit: (id: WorkspaceTabId) => void;
    clock: ReactNode;
    children: ReactNode;
}

function Pulse({ pattern, playing }: Pick<Props,'pattern'|'playing'>) {
    const step = usePlayback(s => s.step);
    const beats = getGroupCount(pattern.timeSignature, pattern.grouping);
    const active = playing ? getRhythmGroupIndexAtStep(pattern, step) : -1;
    return <div className="room-beats" aria-label={`${beats} pulsos`}>
        {Array.from({ length: beats }, (_, i) => <i key={i} className={active === i ? 'lit' : ''} />)}
    </div>;
}

function Chart({ pattern, library, playing, edit }: Pick<Props,'pattern'|'library'|'playing'|'edit'>) {
    const { sequence } = library.harmony.settings;
    const [showUpcomingChord] = useShowUpcomingChord();
    const index = usePlayback(s => s.chordIndex);
    const current = playing ? harmonyGrid(sequence, pattern.timeSignature, pattern.grouping).indices[index] : 0;
    const strip = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const selected = strip.current?.children[current];
        if (strip.current && selected instanceof HTMLElement) strip.current.scrollLeft = selected.offsetLeft;
    }, [current]);
    return <section>
        <div className="desk-row"><b>Progresión · {library.harmony.settings.rootKey}</b>
            <button onClick={() => edit('armonia')}>Editar</button></div>
        {sequence.length ? <div ref={strip} className="room-chords">{sequence.map((step, i) => {
            const hidden = !showUpcomingChord && i !== current;
            return <span key={step.id} aria-current={i === current || undefined} aria-label={hidden ? 'Acorde oculto' : undefined}>
                {hidden ? <span aria-hidden="true">···</span> : <>{symbolForStep(step)}<small>{step.degree}</small></>}
            </span>;
        })}</div> :
            <button className="empty-chart" onClick={() => edit('armonia')}>+ Agregar acordes</button>}
    </section>;
}

const ticks = Array.from({ length: 61 }, (_, i) =>
    <path key={i} transform={`rotate(${i*220/60-110} 160 151)`} d={`M160 6v${i % 5 ? 9 : 19}`} />);

function roomTitle({ title, library }: Props) {
    return title ?? library.active?.title ?? 'Práctica libre';
}

export function PlayRoom(p: Props) {
    const { library, pattern, mixer, playing, locked, edit } = p;
    const last = library.last;
    return <div className="room" data-testid="room">
        <header>
            <strong><svg viewBox="0 0 36 36" aria-hidden="true"><path d="M3 23V13m7 16V7m8 26V3m8 24V9m7 12v-6" stroke="currentColor" strokeWidth="4" strokeLinecap="round"/></svg>cucco</strong>
            <nav aria-label="Herramientas">
                <button onClick={() => edit('ritmos')}>Ritmo</button>
                <button onClick={() => edit('armonia')}>Armonía</button>
                <button onClick={() => edit('mezcla')}>Mezcla</button>
                <button onClick={() => edit('practica')}>Estudio</button>
            </nav>
            {p.clock}
        </header>
        <div className="room-intro"><h1>{roomTitle(p)}</h1><button onClick={p.stage}>⛶ &nbsp; Atril</button></div>
        <div className="room-grid">
            <section className="room-pulse">
                <div className="room-dial">
                    <svg viewBox="0 0 320 204" aria-hidden="true">{ticks}<path stroke="var(--skin-warm)" strokeWidth="6"
                        transform={`rotate(${(library.bpm-30)*220/270-110} 160 151)`} d="M160 5v25"/></svg>
                    <div>{library.bpm}<small>BPM</small></div>
                </div>
                <Pulse pattern={pattern} playing={playing} />
                <div className="room-tempo">
                    <button disabled={locked} aria-label="Bajar tempo" onClick={() => p.nudge(-1)}>−</button>
                    <button disabled={locked} onClick={p.tap}>Tap tempo</button>
                    <button disabled={locked} aria-label="Subir tempo" onClick={() => p.nudge(1)}>+</button>
                </div>
                <button className="room-play" onClick={p.toggle} aria-pressed={playing}>{playing ? '■　Detener' : '▶　Iniciar'}</button>
            </section>
            <div className="room-band">
                <button className="room-cover" onClick={p.browse}>
                    {pattern.coverImage && <img loading="lazy" src={pattern.coverImage} alt="" />}
                    <span><small>Base rítmica · {pattern.timeSignature.join('/')}</small>{pattern.name}</span>
                    <span>⌄</span>
                </button>
                <Chart library={library} pattern={pattern} playing={playing} edit={edit} />
                <section className="room-mix">
                    <div className="desk-row"><b>Mezcla</b><button onClick={() => edit('mezcla')}>Ajustar</button></div>
                    <div>{mixer.visibleChannels.map(channel =>
                        <button key={channel.id} onClick={() => mixer.toggleMute(channel.id)} aria-pressed={channel.isMuted}
                            aria-label={`Silenciar ${mixer.channelLabels[channel.id]}`}>{mixer.channelLabels[channel.id]}</button>)}</div>
                </section>
            </div>
        </div>
        <footer>{last && !playing && !library.active && <button onClick={() => library.load(last)}>Retomar · {last.title} · {last.bpm} BPM</button>}{p.children}</footer>
    </div>;
}
