import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act, within } from '@testing-library/react';
import { MixerConsole } from '../MixerConsole';
import { useMixer } from '../../hooks/useMixer';
import type { MixerEngine } from '../../hooks/useMixer';
import type { RhythmPattern } from '../../rhythms/RhythmPatterns';
import { PRESET_PATTERNS } from '../../rhythms/RhythmPatterns';
import { DEFAULT_CUSTOM_PATTERN, METRONOME_PATTERN_ID } from '../../rhythms/patternLibrary';

const metronome = PRESET_PATTERNS.find(p => p.id === METRONOME_PATTERN_ID)!;
const rock = PRESET_PATTERNS.find(p => p.id === 'rock_basic')!;

/** What App does: the mix lives in `useMixer`, the card only draws it. */
const MixerHarness = ({ pattern, isPlaying = false, getChannelLevel, all = true, ...engine }: { pattern: RhythmPattern; isPlaying?: boolean; all?: boolean; getChannelLevel?: (id: string) => number } & MixerEngine) => {
    const mixer = useMixer(pattern, engine);
    // Most tests look at specific strips: show every strip unless a test asks for the real default.
    const showAll = all || mixer.showAll;
    return (
        <MixerConsole
            channels={showAll ? mixer.channels : mixer.visibleChannels}
            channelLabels={mixer.channelLabels}
            view={mixer.view}
            onViewChange={mixer.setView}
            showAll={showAll}
            onShowAllChange={mixer.setShowAll}
            solo={mixer.solo}
            onToggleSolo={mixer.toggleSolo}
            onVolume={mixer.setVolume}
            onPan={mixer.setPan}
            onToggleMute={mixer.toggleMute}
            pattern={pattern}
            isPlaying={isPlaying}
            getChannelLevel={getChannelLevel}
        />
    );
};

const renderMixer = (pattern = metronome) => {
    const handlers = { onVolumeChange: vi.fn(), onPanChange: vi.fn(), onMuteChange: vi.fn() };
    const utils = render(<MixerHarness pattern={pattern} {...handlers} />);
    return { ...utils, ...handlers };
};

describe('MixerConsole', () => {
    afterEach(() => {
        cleanup();
        localStorage.clear();
    });

    it('keeps the click audible for the metronome preset (C1 regression)', () => {
        const { onMuteChange } = renderMixer(metronome);
        expect(screen.getByTestId('mute-click')).toHaveAttribute('aria-pressed', 'false');
        expect(onMuteChange).toHaveBeenCalledWith('click', false);
        expect(onMuteChange).not.toHaveBeenCalledWith('click', true);
    });

    it('shows the active cymbal instrument in text and mute accessibility labels', () => {
        const jazz = PRESET_PATTERNS.find(pattern => pattern.id === 'jazz_swing')!;
        const blues = PRESET_PATTERNS.find(pattern => pattern.id === 'blues_shuffle')!;
        const pop = PRESET_PATTERNS.find(pattern => pattern.id === 'pop_straight')!;
        const handlers = { onVolumeChange: vi.fn(), onPanChange: vi.fn(), onMuteChange: vi.fn() };
        const { rerender } = render(<MixerHarness pattern={jazz} {...handlers} />);
        const cymbalStrip = () => within(screen.getByTestId('mixer-channel-hihat'));

        expect(cymbalStrip().getByRole('button', { name: 'Silenciar Ride' })).toBeInTheDocument();
        expect(cymbalStrip().getByText('Ride')).toBeInTheDocument();

        rerender(<MixerHarness pattern={blues} {...handlers} />);
        expect(cymbalStrip().getByRole('button', { name: 'Silenciar Ride / Hi-hat' })).toBeInTheDocument();
        expect(cymbalStrip().getByText('Ride / Hi-hat')).toBeInTheDocument();

        rerender(<MixerHarness pattern={pop} {...handlers} />);
        expect(cymbalStrip().getByRole('button', { name: 'Silenciar Hi-hat' })).toBeInTheDocument();
        expect(cymbalStrip().getByText('Hi-hat')).toBeInTheDocument();
    });

    it('keeps the click audible for the custom pattern', () => {
        renderMixer(DEFAULT_CUSTOM_PATTERN);
        expect(screen.getByTestId('mute-click')).toHaveAttribute('aria-pressed', 'false');
    });

    it('mutes the click when a rhythm preset is selected', () => {
        const { rerender, onMuteChange } = renderMixer(metronome);
        rerender(<MixerHarness pattern={rock} onVolumeChange={vi.fn()} onPanChange={vi.fn()} onMuteChange={onMuteChange} />);
        expect(screen.getByTestId('mute-click')).toHaveAttribute('aria-pressed', 'true');
        expect(onMuteChange).toHaveBeenLastCalledWith('click', true);
    });

    it('mute does not overwrite the fader volume (A11)', () => {
        const { onVolumeChange, onMuteChange } = renderMixer(rock);
        onVolumeChange.mockClear();
        fireEvent.click(screen.getByTestId('mute-kick'));
        expect(onMuteChange).toHaveBeenCalledWith('kick', true);
        expect(onVolumeChange).not.toHaveBeenCalledWith('kick', 0);
    });

    it('persists the mixer and respects a manual click choice after reload', () => {
        renderMixer(rock);
        fireEvent.click(screen.getByTestId('mute-click')); // user unmutes the click on a rhythm
        cleanup();
        renderMixer(rock);
        expect(screen.getByTestId('mute-click')).toHaveAttribute('aria-pressed', 'false');
    });

    it('pans with the keyboard', () => {
        const { onPanChange } = renderMixer(rock);
        const knob = screen.getByRole('slider', { name: 'Paneo Bombo de batería' });
        fireEvent.keyDown(knob, { key: 'ArrowRight' });
        expect(onPanChange).toHaveBeenLastCalledWith('kick', 0.05);
        fireEvent.keyDown(knob, { key: 'Home' });
        expect(onPanChange).toHaveBeenLastCalledWith('kick', 0);
    });

    it('changes the volume from the fader', () => {
        const { onVolumeChange } = renderMixer(rock);
        fireEvent.change(screen.getByLabelText('Volumen Bombo de batería'), { target: { value: '0.5' } });
        expect(onVolumeChange).toHaveBeenLastCalledWith('kick', 0.5);
    });

    it('has independent BASS, SYNTH and PIANO strips', () => {
        const { onVolumeChange } = renderMixer();
        const bassStrip = screen.getByTestId('mixer-channel-bass');
        expect(bassStrip).toHaveTextContent('Bajo');
        expect(bassStrip.querySelector('img')).toBeNull();
        expect(bassStrip.querySelector('[role="img"][aria-label="Bajo"]')).toBeInTheDocument();
        expect(screen.getByTestId('mixer-channel-synth')).toHaveTextContent('Teclado');
        expect(screen.getByTestId('mixer-channel-piano')).toHaveTextContent('Piano');
        expect(onVolumeChange).toHaveBeenCalledWith('bass', 0.85);
        expect(onVolumeChange).toHaveBeenCalledWith('piano', 0.9);
    });

    it('keeps a mix saved before the BASS strip existed, inheriting synth only in band styles', () => {
        const old = {
            clickRulePatternId: METRONOME_PATTERN_ID,
            channels: [
                { id: 'bombo', name: 'BOMBO', volume: 0.4, pan: 0, isMuted: true },
                { id: 'synth', name: 'TECLADO', volume: 0.25, pan: -0.4, isMuted: true },
                { id: 'piano', name: 'PIANO', volume: 0.8, pan: 0.1, isMuted: false },
            ],
        };
        localStorage.setItem('metronomo:v1:mixer', JSON.stringify(old));
        localStorage.setItem('metronomo:v1:harmony.style', JSON.stringify('band_zamba'));
        const band = renderMixer();
        expect(band.onVolumeChange).toHaveBeenCalledWith('bass', 0.25);
        expect(band.onPanChange).toHaveBeenCalledWith('bass', -0.4);
        expect(band.onMuteChange).toHaveBeenCalledWith('bass', true);
        expect(band.onVolumeChange).toHaveBeenCalledWith('synth', 0.25);
        expect(screen.getByTestId('mute-bass')).toHaveAttribute('aria-pressed', 'true');
        cleanup();

        localStorage.setItem('metronomo:v1:harmony.style', JSON.stringify('pad'));
        const nonBand = renderMixer();
        expect(nonBand.onVolumeChange).toHaveBeenCalledWith('bass', 0.85);
        expect(nonBand.onMuteChange).toHaveBeenCalledWith('bass', false);
        expect(nonBand.onVolumeChange).toHaveBeenCalledWith('synth', 0.25);
        expect(screen.getByTestId('mute-bass')).toHaveAttribute('aria-pressed', 'false');
    });

    it('keeps a mix saved before the PIANO strip existed, adding the new strip', () => {
        const old = {
            clickRulePatternId: METRONOME_PATTERN_ID,
            channels: [
                { id: 'bombo', name: 'BOMBO', volume: 0.4, pan: 0, isMuted: true },
                { id: 'synth', name: 'TECLADO', volume: 0.2, pan: -0.3, isMuted: false },
                { id: 'ghost', name: 'X', volume: 1, pan: 0, isMuted: false },
            ],
        };
        localStorage.setItem('metronomo:v1:mixer', JSON.stringify(old));
        const { onVolumeChange, onMuteChange } = renderMixer();
        expect(onVolumeChange).toHaveBeenCalledWith('bombo', 0.4);
        expect(onMuteChange).toHaveBeenCalledWith('bombo', true);
        expect(onVolumeChange).toHaveBeenCalledWith('synth', 0.2);
        expect(onVolumeChange).toHaveBeenCalledWith('piano', 0.9);
        expect(screen.getByTestId('mute-piano')).toHaveAttribute('aria-pressed', 'false');
    });

    it.each([
        ['not an object', 'x'],
        ['no valid channel', { clickRulePatternId: null, channels: [{ id: 'ghost' }] }],
        ['bad click rule', { clickRulePatternId: 3, channels: [] }],
        ['channels missing', { clickRulePatternId: null }],
    ])('falls back to the default mix when the stored one is %s', (_, value) => {
        localStorage.setItem('metronomo:v1:mixer', JSON.stringify(value));
        const { onVolumeChange } = renderMixer();
        expect(onVolumeChange).toHaveBeenCalledWith('bombo', 1);
    });

    describe('meters follow each channel output', () => {
        const litSegments = (id: string) =>
            screen.getByTestId(`mixer-channel-${id}`).querySelectorAll('.vu-segment.active').length;

        const setup = (levels: Record<string, number>) => {
            const frames: FrameRequestCallback[] = [];
            vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
            vi.stubGlobal('cancelAnimationFrame', () => {});
            const getChannelLevel = vi.fn((id: string) => levels[id] ?? 0);
            render(<MixerHarness pattern={rock} isPlaying onVolumeChange={vi.fn()} onPanChange={vi.fn()} onMuteChange={vi.fn()} getChannelLevel={getChannelLevel} />);
            act(() => { frames.shift()?.(0); });
        };

        afterEach(() => vi.unstubAllGlobals());

        it('lights only PIANO when only the piano strip has output', () => {
            setup({ piano: 0.9 });
            expect(litSegments('piano')).toBeGreaterThan(0);
            expect(litSegments('synth')).toBe(0);
        });

        it('lights only TECLADO when only the pad strip has output', () => {
            setup({ synth: 0.9 });
            expect(litSegments('synth')).toBeGreaterThan(0);
            expect(litSegments('bass')).toBe(0);
            expect(litSegments('piano')).toBe(0);
        });

        it('lights only BAJO when only the bass strip has output', () => {
            setup({ bass: 0.9 });
            expect(litSegments('bass')).toBeGreaterThan(0);
            expect(litSegments('synth')).toBe(0);
            expect(litSegments('piano')).toBe(0);
        });

        it('does not run a per-frame loop while idle (slow poll only)', () => {
            vi.useFakeTimers();
            const frames: FrameRequestCallback[] = [];
            vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
            vi.stubGlobal('cancelAnimationFrame', () => {});
            render(<MixerHarness pattern={rock} isPlaying={false} onVolumeChange={vi.fn()} onPanChange={vi.fn()} onMuteChange={vi.fn()} getChannelLevel={() => 0} />);
            act(() => { frames.shift()?.(0); });
            expect(frames).toHaveLength(0); // nothing queued right away
            act(() => { vi.advanceTimersByTime(200); });
            expect(frames).toHaveLength(1); // next check comes from the idle timer
            vi.useRealTimers();
        });

        it('does not light TECLADO from chord changes alone', () => {
            setup({});
            expect(litSegments('synth')).toBe(0);
            expect(litSegments('piano')).toBe(0);
        });
    });

    describe('channels in use, solo and the compact view', () => {
        const chacarera = PRESET_PATTERNS.find(p => p.id === 'chacarera_simple') ?? PRESET_PATTERNS[2];

        it('shows only the channels the rhythm uses (plus the click) until "Mostrar todos" is on', () => {
            render(<MixerHarness pattern={rock} all={false} onVolumeChange={vi.fn()} onPanChange={vi.fn()} onMuteChange={vi.fn()} />);
            expect(screen.getByTestId('mixer-channel-kick')).toBeInTheDocument();
            expect(screen.getByTestId('mixer-channel-snare')).toBeInTheDocument();
            expect(screen.getByTestId('mixer-channel-hihat')).toBeInTheDocument();
            expect(screen.getByTestId('mixer-channel-click')).toBeInTheDocument();
            expect(screen.queryByTestId('mixer-channel-bombo')).toBeNull();
            expect(screen.queryByTestId('mixer-channel-piano')).toBeNull();
            fireEvent.click(screen.getByRole('switch', { name: 'Mostrar todos' }));
            expect(screen.getByTestId('mixer-channel-bombo')).toBeInTheDocument();
            expect(screen.getByTestId('mixer-channel-piano')).toBeInTheDocument();
            expect(localStorage.getItem('metronomo:v1:mixer.showAll')).toBe('true');
        });

        it('adds the keyboard and piano strips once a harmony exists in non-band styles', () => {
            localStorage.setItem('metronomo:v1:harmony.style', JSON.stringify('pad'));
            localStorage.setItem('metronomo:v1:harmony.sequence', JSON.stringify([{ degree: 'I', durationUnits: 2, notes: ['C4'] }]));
            render(<MixerHarness pattern={rock} all={false} onVolumeChange={vi.fn()} onPanChange={vi.fn()} onMuteChange={vi.fn()} />);
            expect(screen.getByTestId('mixer-channel-synth')).toBeInTheDocument();
            expect(screen.getByTestId('mixer-channel-piano')).toBeInTheDocument();
            expect(screen.queryByTestId('mixer-channel-bass')).toBeNull();
        });

        it('shows bass and piano (without renaming synth) when a harmony exists in band styles', () => {
            localStorage.setItem('metronomo:v1:harmony.style', JSON.stringify('band_zamba'));
            localStorage.setItem('metronomo:v1:harmony.sequence', JSON.stringify([{ degree: 'I', durationUnits: 2, notes: ['C4'] }]));
            render(<MixerHarness pattern={rock} all={false} onVolumeChange={vi.fn()} onPanChange={vi.fn()} onMuteChange={vi.fn()} />);
            expect(screen.getByTestId('mixer-channel-bass')).toHaveTextContent('Bajo');
            expect(screen.getByTestId('mixer-channel-piano')).toHaveTextContent('Piano');
            expect(screen.queryByTestId('mixer-channel-synth')).toBeNull();
            fireEvent.click(screen.getByRole('switch', { name: 'Mostrar todos' }));
            expect(screen.getByTestId('mixer-channel-synth')).toHaveTextContent('Teclado');
            expect(screen.getByTestId('mixer-channel-bass')).toHaveTextContent('Bajo');
        });

        it('adds the piano strip when a melody is recorded', () => {
            localStorage.setItem('metronomo:v1:piano.melody.v1', JSON.stringify({ bars: 1, subdivision: 4, notes: [{ step: 0, midi: 60, velocity: 0.9, length: 1 }] }));
            render(<MixerHarness pattern={rock} all={false} onVolumeChange={vi.fn()} onPanChange={vi.fn()} onMuteChange={vi.fn()} />);
            expect(screen.getByTestId('mixer-channel-piano')).toBeInTheDocument();
            expect(screen.queryByTestId('mixer-channel-synth')).toBeNull();
        });

        it('does not count an empty melody as a use of the piano', () => {
            localStorage.setItem('metronomo:v1:piano.melody.v1', JSON.stringify({ bars: 1, subdivision: 4, notes: [] }));
            render(<MixerHarness pattern={rock} all={false} onVolumeChange={vi.fn()} onPanChange={vi.fn()} onMuteChange={vi.fn()} />);
            expect(screen.queryByTestId('mixer-channel-piano')).toBeNull();
        });

        it('solo mutes every other channel in the engine and restores the user mutes afterwards', () => {
            const { onMuteChange } = renderMixer(rock);
            fireEvent.click(screen.getByTestId('mute-snare'));
            fireEvent.click(screen.getByTestId('solo-kick'));
            expect(screen.getByTestId('solo-kick')).toHaveAttribute('aria-pressed', 'true');
            expect(onMuteChange).toHaveBeenLastCalledWith('piano', true);
            expect(onMuteChange).toHaveBeenCalledWith('hihat', true);
            expect(onMuteChange.mock.calls.filter(c => c[0] === 'kick').at(-1)).toEqual(['kick', false]);
            fireEvent.click(screen.getByTestId('solo-kick'));
            // Back to the user's own mutes: the snare was muted by hand, the hi-hat was not.
            expect(onMuteChange.mock.calls.filter(c => c[0] === 'snare').at(-1)).toEqual(['snare', true]);
            expect(onMuteChange.mock.calls.filter(c => c[0] === 'hihat').at(-1)).toEqual(['hihat', false]);
        });

        it('lets a soloed channel win over its own mute', () => {
            const { onMuteChange } = renderMixer(rock);
            fireEvent.click(screen.getByTestId('mute-kick'));
            fireEvent.click(screen.getByTestId('solo-kick'));
            expect(onMuteChange.mock.calls.filter(c => c[0] === 'kick').at(-1)).toEqual(['kick', false]);
        });

        it('keeps a soloed strip on screen even if the rhythm does not use it', () => {
            render(<MixerHarness pattern={rock} all={false} onVolumeChange={vi.fn()} onPanChange={vi.fn()} onMuteChange={vi.fn()} />);
            fireEvent.click(screen.getByRole('switch', { name: 'Mostrar todos' }));
            fireEvent.click(screen.getByTestId('solo-bombo'));
            fireEvent.click(screen.getByRole('switch', { name: 'Mostrar todos' }));
            expect(screen.getByTestId('mixer-channel-bombo')).toBeInTheDocument();
        });

        it('switches to the compact rows with horizontal sliders and a dB readout', () => {
            const { onVolumeChange, onPanChange } = renderMixer(rock);
            fireEvent.click(screen.getByRole('button', { name: 'Compacta' }));
            expect(localStorage.getItem('metronomo:v1:mixer.view')).toBe('"compact"');
            expect(document.querySelector('.mixer-channels-container')).toBeNull();
            expect(screen.getByTestId('db-kick')).toHaveTextContent('0 dB');
            const volume = screen.getByRole('slider', { name: 'Volumen Bombo de batería' });
            fireEvent.change(volume, { target: { value: '0.5' } });
            expect(onVolumeChange).toHaveBeenLastCalledWith('kick', 0.5);
            expect(screen.getByTestId('db-kick')).toHaveTextContent('−6 dB');
            const pan = screen.getByRole('slider', { name: 'Paneo Bombo de batería' });
            fireEvent.change(pan, { target: { value: '0.25' } });
            expect(onPanChange).toHaveBeenLastCalledWith('kick', 0.25);
            fireEvent.doubleClick(pan);
            expect(onPanChange).toHaveBeenLastCalledWith('kick', 0);
            // The same mute / solo buttons work here.
            fireEvent.click(screen.getByTestId('mute-kick'));
            expect(screen.getByTestId('mute-kick')).toHaveAttribute('aria-pressed', 'true');
            fireEvent.click(screen.getByRole('button', { name: 'Consola' }));
            expect(document.querySelector('.mixer-channels-container')).not.toBeNull();
        });

        it('starts compact on a phone unless the user chose a view', () => {
            vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('599.98'), media: q, addEventListener: () => {}, removeEventListener: () => {} }));
            renderMixer(rock);
            expect(document.querySelector('.mixer-rows')).not.toBeNull();
            cleanup();
            localStorage.setItem('metronomo:v1:mixer.view', '"console"');
            renderMixer(rock);
            expect(document.querySelector('.mixer-channels-container')).not.toBeNull();
            vi.unstubAllGlobals();
        });

        it('paints the level bar of a compact row', () => {
            const frames: FrameRequestCallback[] = [];
            vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
            vi.stubGlobal('cancelAnimationFrame', () => {});
            localStorage.setItem('metronomo:v1:mixer.view', '"compact"');
            render(<MixerHarness pattern={chacarera} isPlaying onVolumeChange={vi.fn()} onPanChange={vi.fn()} onMuteChange={vi.fn()} getChannelLevel={(id) => (id === 'piano' ? 0.8 : 0)} />);
            act(() => { frames.shift()?.(0); });
            const fill = screen.getByTestId('mixer-channel-piano').querySelector<HTMLElement>('.vu-fill')!;
            expect(fill.style.transform).toBe('scaleX(0.8)');
            vi.unstubAllGlobals();
        });
    });
});
