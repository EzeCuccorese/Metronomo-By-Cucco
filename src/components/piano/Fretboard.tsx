import { useCallback, useEffect, useRef } from 'react';
import type React from 'react';
import { pitchClass, spanishNoteLabel, spanishNoteName } from '../../audio/piano/notes';
import { FRETBOARD_LAST_FRET, fretboardMidi, STANDARD_GUITAR_TUNING } from '../../theory/fretboard';

export interface FretboardProps {
    pressed: ReadonlySet<number>;
    chordPcs: ReadonlySet<number>;
    chordRootPc: number | null;
    scalePcs: ReadonlySet<number> | null;
    onNoteOn: (midi: number, velocity: number) => void;
    onNoteOff: (midi: number) => void;
}

interface FretPositionProps {
    midi: number;
    stringIndex: number;
    fret: number;
    stringLabel: string;
    isPressed: boolean;
    inChord: boolean;
    isRoot: boolean;
    inScale: boolean;
    onPointerDown: (midi: number, event: React.PointerEvent<HTMLButtonElement>) => void;
    onPointerMove: (event: React.PointerEvent<HTMLButtonElement>) => void;
    onPointerUp: (event: React.PointerEvent<HTMLButtonElement>) => void;
    onPointerCancel: (event: React.PointerEvent<HTMLButtonElement>) => void;
    onLostPointerCapture: (event: React.PointerEvent<HTMLButtonElement>) => void;
    onKeyDown: (midi: number, event: React.KeyboardEvent<HTMLButtonElement>) => void;
    onKeyUp: (midi: number, event: React.KeyboardEvent<HTMLButtonElement>) => void;
    onBlur: (midi: number) => void;
}

const STRING_LABELS = ['1 · Mi', '2 · Si', '3 · Sol', '4 · Re', '5 · La', '6 · Mi'];
const MARKER_FRETS = new Set([3, 5, 7, 9, 12]);
const FRETBOARD_COLORS = {
    pressed: '#714500',
    root: '#9f1d38',
    chord: '#005f80',
    scale: '#2b5d37',
    neutral: '#263242',
} as const;
const POINTER_START_DELAY_MS = 90;
const TAP_SOUND_MS = 70;
const DRAG_THRESHOLD_PX = 8;

interface HeldPointer {
    midi: number;
    startX: number;
    startY: number;
    timer: number | null;
    active: boolean;
    dragged: boolean;
}

function fretColor(isPressed: boolean, isRoot: boolean, inChord: boolean, inScale: boolean): string {
    if (isPressed) return FRETBOARD_COLORS.pressed;
    if (isRoot) return FRETBOARD_COLORS.root;
    if (inChord) return FRETBOARD_COLORS.chord;
    return inScale ? FRETBOARD_COLORS.scale : FRETBOARD_COLORS.neutral;
}

function FretPosition({ midi, stringIndex, fret, stringLabel, isPressed, inChord, isRoot, inScale, onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onLostPointerCapture, onKeyDown, onKeyUp, onBlur }: FretPositionProps) {
    const noteRole = isRoot ? 'fundamental del acorde' : inChord ? 'nota del acorde' : '';
    const label = `${stringLabel}, traste ${fret}, ${spanishNoteLabel(midi)}${noteRole ? `, ${noteRole}` : ''}`;
    return (
        <button
            type="button"
            data-midi={midi}
            data-fret={fret}
            data-string-index={stringIndex}
            data-testid={`fret-${stringIndex}-${fret}`}
            data-chord={inChord || undefined}
            data-root={isRoot || undefined}
            data-scale={inScale || undefined}
            aria-label={label}
            aria-pressed={isPressed}
            onPointerDown={event => onPointerDown(midi, event)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
            onLostPointerCapture={onLostPointerCapture}
            onKeyDown={event => onKeyDown(midi, event)}
            onKeyUp={event => onKeyUp(midi, event)}
            onBlur={() => onBlur(midi)}
            style={{ position: 'relative', minWidth: 44, minHeight: 44, padding: '2px 1px 10px', border: '1px solid #526174', borderRadius: 5, color: '#fff', background: fretColor(isPressed, isRoot, inChord, inScale), cursor: 'pointer', touchAction: 'auto', font: 'inherit', fontSize: 11, fontWeight: 600, outlineOffset: 2 }}
        >
            <span aria-hidden="true">{spanishNoteName(midi)}</span>
            {MARKER_FRETS.has(fret) && <span aria-hidden="true" style={{ position: 'absolute', inset: 'auto 0 2px', fontSize: 9, opacity: 0.75 }}>{fret === 12 ? '◆' : '•'}</span>}
        </button>
    );
}

export default function Fretboard({ pressed, chordPcs, chordRootPc, scalePcs, onNoteOn, onNoteOff }: FretboardProps) {
    const pointers = useRef(new Map<number, HeldPointer>());
    const keyboardHeld = useRef(new Set<number>());
    const releaseAll = useCallback(() => {
        pointers.current.forEach(pointer => {
            if (pointer.timer !== null) window.clearTimeout(pointer.timer);
            if (pointer.active) onNoteOff(pointer.midi);
        });
        pointers.current.clear();
        keyboardHeld.current.forEach(midi => onNoteOff(midi));
        keyboardHeld.current.clear();
    }, [onNoteOff]);

    useEffect(() => {
        window.addEventListener('blur', releaseAll);
        return () => {
            window.removeEventListener('blur', releaseAll);
            releaseAll();
        };
    }, [releaseAll]);

    const releasePointer = useCallback((pointerId: number) => {
        const pointer = pointers.current.get(pointerId);
        if (!pointer) return;
        if (pointer.timer !== null) window.clearTimeout(pointer.timer);
        pointers.current.delete(pointerId);
        if (pointer.active) onNoteOff(pointer.midi);
    }, [onNoteOff]);

    const handlePointerDown = useCallback((midi: number, event: React.PointerEvent<HTMLButtonElement>) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        releasePointer(event.pointerId);
        const pointer: HeldPointer = { midi, startX: event.clientX, startY: event.clientY, timer: null, active: false, dragged: false };
        pointers.current.set(event.pointerId, pointer);
        if (event.pointerType === 'mouse') {
            pointer.active = true;
            onNoteOn(midi, 0.8);
        } else {
            pointer.timer = window.setTimeout(() => {
                if (pointer.dragged || pointers.current.get(event.pointerId) !== pointer) return;
                pointer.active = true;
                pointer.timer = null;
                onNoteOn(midi, 0.8);
            }, POINTER_START_DELAY_MS);
        }
        event.currentTarget.focus({ preventScroll: true });
    }, [onNoteOn, releasePointer]);

    const handlePointerMove = useCallback((event: React.PointerEvent<HTMLButtonElement>) => {
        const pointer = pointers.current.get(event.pointerId);
        if (!pointer || pointer.dragged) return;
        const distance = Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY);
        if (distance < DRAG_THRESHOLD_PX) return;
        pointer.dragged = true;
        if (pointer.timer !== null) window.clearTimeout(pointer.timer);
        pointer.timer = null;
        if (pointer.active) {
            pointer.active = false;
            onNoteOff(pointer.midi);
        }
    }, [onNoteOff]);

    const handlePointerUp = useCallback((event: React.PointerEvent<HTMLButtonElement>) => {
        const pointer = pointers.current.get(event.pointerId);
        if (!pointer) return;
        if (pointer.timer !== null) window.clearTimeout(pointer.timer);
        pointer.timer = null;
        if (pointer.dragged) {
            pointers.current.delete(event.pointerId);
            return;
        }
        if (!pointer.active) {
            pointer.active = true;
            onNoteOn(pointer.midi, 0.8);
            pointer.timer = window.setTimeout(() => releasePointer(event.pointerId), TAP_SOUND_MS);
            return;
        }
        releasePointer(event.pointerId);
    }, [onNoteOn, releasePointer]);

    const handleKeyDown = useCallback((midi: number, event: React.KeyboardEvent<HTMLButtonElement>) => {
        if ((event.key !== 'Enter' && event.key !== ' ') || event.repeat || keyboardHeld.current.has(midi)) return;
        event.preventDefault();
        keyboardHeld.current.add(midi);
        onNoteOn(midi, 0.8);
    }, [onNoteOn]);

    const handleKeyUp = useCallback((midi: number, event: React.KeyboardEvent<HTMLButtonElement>) => {
        if ((event.key !== 'Enter' && event.key !== ' ') || !keyboardHeld.current.delete(midi)) return;
        event.preventDefault();
        onNoteOff(midi);
    }, [onNoteOff]);

    const handleBlur = useCallback((midi: number) => {
        if (keyboardHeld.current.delete(midi)) onNoteOff(midi);
    }, [onNoteOff]);

    return (
        <>
        <div role="group" aria-label="Leyenda del diapasón" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', alignItems: 'center', marginBottom: 6, color: '#e2e8f0', fontSize: 11 }}>
                {[
                ['raíz', FRETBOARD_COLORS.root],
                ['acorde', FRETBOARD_COLORS.chord],
                ['escala', FRETBOARD_COLORS.scale],
            ].map(([label, color]) => (
                <span key={label} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: '50%', background: color }} />
                    {label}
                </span>
            ))}
        </div>
        <div data-testid="fretboard-scroll" style={{ width: '100%', maxWidth: '100%', overflowX: 'auto', overscrollBehaviorX: 'contain', touchAction: 'auto', paddingBottom: 8 }}>
            <div role="group" aria-label="Diapasón de guitarra, afinación estándar" data-testid="fretboard" style={{ display: 'grid', gridTemplateColumns: '54px repeat(13, minmax(44px, 1fr))', minWidth: 652, gap: 2, alignItems: 'stretch' }}>
                <span aria-hidden="true" style={{ position: 'sticky', left: 0, zIndex: 3, background: '#111827' }} />
                {Array.from({ length: FRETBOARD_LAST_FRET + 1 }, (_, fret) => (
                    <span key={`label-${fret}`} aria-hidden="true" style={{ textAlign: 'center', color: '#aeb9c8', fontSize: 12, padding: '4px 0' }}>{fret}</span>
                ))}
                {STANDARD_GUITAR_TUNING.slice().reverse().map((_, rowIndex) => {
                    const stringIndex = STANDARD_GUITAR_TUNING.length - 1 - rowIndex;
                    const stringLabel = STRING_LABELS[rowIndex];
                    return (
                        <div key={stringIndex} style={{ display: 'contents' }}>
                            <span style={{ position: 'sticky', left: 0, zIndex: 2, alignSelf: 'center', color: '#f1f5f9', background: '#111827', fontSize: 11, fontWeight: 600, minHeight: 44, display: 'flex', alignItems: 'center' }}>{stringLabel}</span>
                            {Array.from({ length: FRETBOARD_LAST_FRET + 1 }, (_, fret) => {
                                const midi = fretboardMidi(stringIndex, fret);
                                if (midi === null) return null;
                                const pc = pitchClass(midi);
                                const inChord = chordPcs.has(pc);
                                const isRoot = inChord && chordRootPc === pc;
                                const inScale = scalePcs?.has(pc) ?? false;
                                return <FretPosition key={fret} midi={midi} stringIndex={stringIndex} fret={fret} stringLabel={stringLabel} isPressed={pressed.has(midi)} inChord={inChord} isRoot={isRoot} inScale={inScale} onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={event => releasePointer(event.pointerId)} onLostPointerCapture={event => releasePointer(event.pointerId)} onKeyDown={handleKeyDown} onKeyUp={handleKeyUp} onBlur={handleBlur} />;
                            })}
                        </div>
                    );
                })}
            </div>
        </div>
        </>
    );
}
