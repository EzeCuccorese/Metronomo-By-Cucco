import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { useState } from 'react';
import PatternEditor from '../PatternEditor';
import type { RhythmPattern } from '../../rhythms/RhythmPatterns';
import { DEFAULT_CUSTOM_PATTERN, resolvePattern } from '../../rhythms/patternLibrary';

function Harness({ initial, onChange }: { initial: RhythmPattern; onChange: (p: RhythmPattern) => void }) {
    const [pattern, setPattern] = useState(initial);
    return <PatternEditor pattern={pattern} onPatternUpdate={p => { setPattern(p); onChange(p); }} />;
}

const setup = (initial: RhythmPattern = DEFAULT_CUSTOM_PATTERN) => {
    const onChange = vi.fn();
    render(<Harness initial={initial} onChange={onChange} />);
    return { onChange, last: () => onChange.mock.calls.at(-1)![0] as RhythmPattern };
};

describe('PatternEditor', () => {
    afterEach(cleanup);

    it('adds a note with a click and toggles it off with a second click', () => {
        const { last } = setup();
        const cell = screen.getByTestId('cell-kick-1');
        fireEvent.pointerDown(cell, { button: 0 });
        expect(last().steps).toEqual([{ step: 1, instrument: 'kick', velocity: 0.7, modifier: undefined }]);
        expect(screen.getByTestId('cell-kick-1')).toHaveAttribute('aria-pressed', 'true');

        fireEvent.pointerDown(screen.getByTestId('cell-kick-1'), { button: 0 });
        expect(last().steps).toEqual([]);
    });

    it('is operable from the keyboard', () => {
        const { last } = setup();
        fireEvent.keyDown(screen.getByTestId('cell-snare-5'), { key: 'Enter' });
        expect(last().steps[0]).toMatchObject({ step: 5, instrument: 'snare' });
    });

    it('switches to a real 6/8 meter', async () => {
        const { last } = setup();
        fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Compás' }));
        fireEvent.click(within(await screen.findByRole('listbox')).getByText('6/8'));
        expect(last().timeSignature).toEqual([6, 8]);
        expect(last().subdivision).toBe(12); // sixteenths stay sixteenths: 2 per eighth
    });

    it('enters 7/8 with sixteenth-note resolution and the default 2+2+3 grouping', async () => {
        const { last } = setup();
        fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Compás' }));
        fireEvent.click(within(await screen.findByRole('listbox')).getByText('7/8'));
        expect(last().timeSignature).toEqual([7, 8]);
        expect(last().subdivision).toBe(14);
        expect(last().grouping).toEqual([2, 2, 3]);
    });

    it('offers 7/8 with explicit groupings and redraws accent boundaries without changing notes', async () => {
        const initial = {
            ...DEFAULT_CUSTOM_PATTERN,
            timeSignature: [7, 8] as [number, number],
            subdivision: 14,
            grouping: [2, 2, 3],
            steps: [{ step: 5, instrument: 'kick' as const, velocity: 0.9 }],
        };
        const { last } = setup(initial);

        expect(screen.getByTestId('pattern-grid')).toHaveAttribute('aria-label', 'Grilla de 14 pasos en 7/8');
        expect([1, 5, 9].map(step => screen.getByTestId(`cell-kick-${step}`).getAttribute('data-group-start'))).toEqual(['true', 'true', 'true']);
        expect([7, 11].map(step => screen.getByTestId(`cell-kick-${step}`).getAttribute('data-group-start'))).toEqual(['false', 'false']);

        fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Agrupación de 7/8' }));
        fireEvent.click(within(await screen.findByRole('listbox')).getByText('3+2+2'));
        expect(last().grouping).toEqual([3, 2, 2]);
        expect(last().steps).toEqual(initial.steps);
        expect([1, 7, 11].map(step => screen.getByTestId(`cell-kick-${step}`).getAttribute('data-group-start'))).toEqual(['true', 'true', 'true']);
    });

    it('supports a 7-column eighth grid and clears grouping when leaving 7/8', async () => {
        const initial = {
            ...DEFAULT_CUSTOM_PATTERN,
            timeSignature: [7, 8] as [number, number],
            subdivision: 14,
            grouping: [3, 2, 2],
            steps: [{ step: 7, instrument: 'snare' as const, velocity: 0.7 }],
        };
        const { last } = setup(initial);
        fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Subdivisión' }));
        fireEvent.click(within(await screen.findByRole('listbox')).getByText('Corcheas'));
        expect(last().subdivision).toBe(7);
        expect(screen.getByTestId('pattern-grid')).toHaveAttribute('aria-label', 'Grilla de 7 pasos en 7/8');

        fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Compás' }));
        fireEvent.click(within(await screen.findByRole('listbox')).getByText('4/4'));
        expect(last().timeSignature).toEqual([4, 4]);
        expect(last().grouping).toBeUndefined();
        expect(last().steps).toContainEqual({ step: 7, instrument: 'snare', velocity: 0.7 });
    });

    it('clears the pattern and can undo it', () => {
        const initial = { ...DEFAULT_CUSTOM_PATTERN, steps: [{ step: 1, instrument: 'kick' as const, velocity: 1 }] };
        const { last } = setup(initial);
        fireEvent.click(screen.getByRole('button', { name: 'Borrar patrón' }));
        expect(last().steps).toEqual([]);
        fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }));
        expect(last().steps).toEqual(initial.steps);
    });

    it('only offers restore for edited presets', () => {
        const onRestore = vi.fn();
        render(<PatternEditor pattern={DEFAULT_CUSTOM_PATTERN} onPatternUpdate={vi.fn()} canRestore onRestore={onRestore} />);
        fireEvent.click(screen.getByRole('button', { name: 'Restaurar ritmo original' }));
        expect(onRestore).toHaveBeenCalled();
    });

    it('preserves programmed steps across non-destructive figure switches (Corcheas -> Tresillos -> Negras -> Corcheas)', async () => {
        const rock = resolvePattern('rock_basic', {});
        const { last } = setup(rock);

        const pickSub = async (name: string) => {
            fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Subdivisión' }));
            fireEvent.click(within(await screen.findByRole('listbox')).getByText(name));
        };

        await pickSub('Tresillos');
        expect(last().subdivision).toBe(12);
        await pickSub('Negras');
        expect(last().subdivision).toBe(4);
        await pickSub('Corcheas');
        expect(last().subdivision).toBe(8);
        expect(last().steps).toEqual(rock.steps);
    });

    it('renders SVG note glyphs without broken Unicode SMP glyphs and hides phantom Aro rows on Zamba', () => {
        const zamba = resolvePattern('zamba', {});
        const { container } = render(<PatternEditor pattern={zamba} onPatternUpdate={vi.fn()} />);
        expect(container.textContent).not.toContain('𝅘𝅥𝅯');
        expect(container.textContent).not.toContain('𝅘𝅥𝅰');
        expect(screen.queryByText('Aro')).toBeNull();
        expect(screen.getByTestId('cell-bombo_leguero-9').querySelector('svg')).not.toBeNull();
    });
});
