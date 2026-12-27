import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act, waitForElementToBeRemoved } from '@testing-library/react';
import { useState } from 'react';
import { DEFAULT_PERFORMANCE, type PerformanceSettings } from '../../audio/performanceSettings';
import type { ArrangementCues } from '../../audio/arrangementCues';
import { PerformanceDialog } from '../PerformanceDialog';

type PerformanceWithCues = PerformanceSettings & { cues?: ArrangementCues };

function Harness({ initial = DEFAULT_PERFORMANCE, onChange }: { initial?: PerformanceSettings; onChange?: (next: PerformanceSettings) => void }) {
    const [value, setValue] = useState<PerformanceSettings>(initial);
    return (
        <PerformanceDialog
            value={value}
            onChange={(next) => {
                setValue(next);
                onChange?.(next);
            }}
        />
    );
}

describe('PerformanceDialog', () => {
    it('opens the accessible dialog, distinguishes precise click from band, and closes with Escape', async () => {
        render(<Harness />);
        fireEvent.click(screen.getByTestId('performance-trigger'));
        const dialog = await screen.findByRole('dialog', { name: 'Interpretación' });
        expect(dialog).toBeVisible();
        expect(screen.getByTestId('performance-click-note')).toHaveTextContent(/clic preciso/i);
        expect(screen.getByTestId('performance-click-note')).toHaveTextContent(/banda/i);

        fireEvent.keyDown(dialog, { key: 'Escape' });
        await waitForElementToBeRemoved(() => screen.queryByRole('dialog', { name: 'Interpretación' }));
    });

    it('updates humanization, variation, density and articulation and resets to defaults', async () => {
        const onChange = vi.fn();
        render(<Harness onChange={onChange} />);
        fireEvent.click(screen.getByTestId('performance-trigger'));
        await screen.findByRole('dialog', { name: 'Interpretación' });

        const humanize = screen.getByRole('slider', { name: 'Humanización en milisegundos' });
        fireEvent.change(humanize, { target: { value: '12' } });
        expect(screen.getByTestId('performance-humanize-value')).toHaveTextContent('±6 ms');
        expect(humanize).toHaveAttribute('aria-valuetext', '±6 ms');

        const variation = screen.getByRole('slider', { name: 'Intensidad de variación' });
        fireEvent.change(variation, { target: { value: '45' } });
        expect(screen.getByTestId('performance-variation-value')).toHaveTextContent('45 %');

        fireEvent.click(screen.getByRole('button', { name: 'Completa' }));
        expect(screen.getByRole('button', { name: 'Completa' })).toHaveAttribute('aria-pressed', 'true');

        fireEvent.click(screen.getByRole('button', { name: 'Corta' }));
        expect(screen.getByRole('button', { name: 'Corta' })).toHaveAttribute('aria-pressed', 'true');

        expect(onChange).toHaveBeenLastCalledWith({
            seed: null,
            humanizeMs: 12,
            variation: 45,
            density: 'full',
            articulation: 'short',
        });

        const reset = screen.getByTestId('performance-reset');
        expect(reset).toBeEnabled();
        fireEvent.click(reset);
        expect(onChange).toHaveBeenLastCalledWith(DEFAULT_PERFORMANCE);
        expect(reset).toBeDisabled();
    });

    it('validates reproducible seed bounds (0..999999 or empty)', async () => {
        const onChange = vi.fn();
        render(<Harness onChange={onChange} />);
        fireEvent.click(screen.getByTestId('performance-trigger'));
        await screen.findByRole('dialog', { name: 'Interpretación' });

        const seedInput = screen.getByTestId('performance-seed-input') as HTMLInputElement;

        fireEvent.change(seedInput, { target: { value: '1000000' } });
        expect(screen.getByText(/0 y 999999/)).toBeInTheDocument();
        expect(onChange).not.toHaveBeenCalled();

        fireEvent.change(seedInput, { target: { value: '-5' } });
        expect(screen.getByText(/0 y 999999/)).toBeInTheDocument();
        expect(onChange).not.toHaveBeenCalled();

        fireEvent.change(seedInput, { target: { value: '12.5' } });
        expect(screen.getByText(/0 y 999999/)).toBeInTheDocument();
        expect(onChange).not.toHaveBeenCalled();

        fireEvent.change(seedInput, { target: { value: '0' } });
        expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_PERFORMANCE, seed: 0 });

        fireEvent.change(seedInput, { target: { value: '999999' } });
        expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_PERFORMANCE, seed: 999999 });

        fireEvent.click(screen.getByTestId('performance-seed-clear'));
        expect(seedInput.value).toBe('');
        expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_PERFORMANCE, seed: null });
    });

    it('supports keyboard interaction on sliders and density/articulation toggle buttons', async () => {
        const onChange = vi.fn();
        render(<Harness onChange={onChange} />);
        fireEvent.click(screen.getByTestId('performance-trigger'));
        await screen.findByRole('dialog', { name: 'Interpretación' });

        const light = screen.getByRole('button', { name: 'Liviana' });
        act(() => { light.focus(); });
        expect(light).toHaveFocus();
        fireEvent.click(light);
        expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_PERFORMANCE, density: 'light' });

        const longBtn = screen.getByRole('button', { name: 'Larga' });
        act(() => { longBtn.focus(); });
        expect(longBtn).toHaveFocus();
        fireEvent.click(longBtn);
        expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_PERFORMANCE, density: 'light', articulation: 'long' });
    });

    it('displays half of the stored humanization window across zero, odd and max values with matching aria-valuetext', async () => {
        const onChange = vi.fn();
        render(<Harness onChange={onChange} />);
        fireEvent.click(screen.getByTestId('performance-trigger'));
        await screen.findByRole('dialog', { name: 'Interpretación' });

        const humanize = screen.getByRole('slider', { name: 'Humanización en milisegundos' });
        const readout = screen.getByTestId('performance-humanize-value');

        expect(readout).toHaveTextContent('0 ms');
        expect(humanize).toHaveAttribute('aria-valuetext', '0 ms');

        for (const [windowMs, expected] of [
            [1, '±0,5 ms'],
            [15, '±7,5 ms'],
            [30, '±15 ms'],
        ] as const) {
            fireEvent.change(humanize, { target: { value: String(windowMs) } });
            expect(readout).toHaveTextContent(expected);
            expect(humanize).toHaveAttribute('aria-valuetext', expected);
            expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_PERFORMANCE, humanizeMs: windowMs });
        }
    });

    it('keeps Fraseo collapsed initially, updates cues, clarifies folk forms, and clears cues on reset', async () => {
        const onChange = vi.fn();
        render(<Harness onChange={onChange} />);
        fireEvent.click(screen.getByTestId('performance-trigger'));
        await screen.findByRole('dialog', { name: 'Interpretación' });

        const toggle = screen.getByTestId('performance-cues-toggle');
        expect(toggle).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByTestId('performance-cues-panel')).toBeNull();

        fireEvent.click(toggle);
        expect(toggle).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByTestId('performance-cues-note')).toHaveTextContent(/formas folclóricas/i);

        fireEvent.click(screen.getByRole('switch', { name: 'Entrada de un compás solo percusión' }));
        expect(onChange).toHaveBeenLastCalledWith({
            ...DEFAULT_PERFORMANCE,
            cues: { intro: true, breakEvery: 0, ending: false },
        });

        fireEvent.click(screen.getByRole('button', { name: 'Cada 4 compases' }));
        expect(onChange).toHaveBeenLastCalledWith({
            ...DEFAULT_PERFORMANCE,
            cues: { intro: true, breakEvery: 4, ending: false },
        });

        fireEvent.click(screen.getByRole('switch', { name: 'Final solo primer pulso del último compás' }));
        expect(onChange).toHaveBeenLastCalledWith({
            ...DEFAULT_PERFORMANCE,
            cues: { intro: true, breakEvery: 4, ending: true },
        });

        const reset = screen.getByTestId('performance-reset');
        expect(reset).toBeEnabled();
        fireEvent.click(reset);
        const resetArg = onChange.mock.calls.at(-1)![0] as PerformanceWithCues;
        expect(resetArg).toEqual(DEFAULT_PERFORMANCE);
        expect(resetArg.cues).toBeUndefined();
        expect(reset).toBeDisabled();
    });

    it('treats missing cues as defaults and omits cues when toggled back to default values', async () => {
        const onChange = vi.fn();
        render(<Harness onChange={onChange} />);
        fireEvent.click(screen.getByTestId('performance-trigger'));
        await screen.findByRole('dialog', { name: 'Interpretación' });

        fireEvent.click(screen.getByTestId('performance-cues-toggle'));
        fireEvent.click(screen.getByRole('button', { name: 'Cada 8 compases' }));
        expect(onChange).toHaveBeenLastCalledWith({
            ...DEFAULT_PERFORMANCE,
            cues: { intro: false, breakEvery: 8, ending: false },
        });

        fireEvent.click(screen.getByRole('button', { name: 'No, sin cortes' }));
        const reverted = onChange.mock.calls.at(-1)![0] as PerformanceWithCues;
        expect(reverted.cues).toBeUndefined();
        expect(screen.getByTestId('performance-reset')).toBeDisabled();
    });
});
