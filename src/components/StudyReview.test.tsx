import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudyReview } from './StudyReview';
import type { LogEntry } from '../state/routine';

function entry(changes: Partial<LogEntry> = {}): LogEntry {
    return { id: 'record-1', exercise: 'scale-a', date: new Date(2026, 0, 5, 12).getTime(), bpm: 80,
        notes: '', result: 'Difícil', ...changes };
}

afterEach(() => vi.useRealTimers());

describe('StudyReview', () => {
    it('shows dated reported evidence and opens its record and exercise without starting playback', () => {
        const openRecord = vi.fn();
        const loadExercise = vi.fn();
        render(<StudyReview history={[entry()]} exercises={[{ id: 'scale-a', title: 'Escala mayor' }]}
            routineActive={false} onOpenRecord={openRecord} onLoadExercise={loadExercise} />);

        fireEvent.click(screen.getByText('Repasos sugeridos (1)'));
        expect(screen.getAllByText((_, element) => element?.textContent?.includes('autoevaluación') === true &&
            element.textContent.includes('Difícil') && element.textContent.includes('2026')).length).toBeGreaterThan(0);
        fireEvent.click(screen.getByRole('button', { name: 'Abrir registro' }));
        fireEvent.click(screen.getByRole('button', { name: 'Cargar ejercicio' }));
        expect(openRecord).toHaveBeenCalledWith('record-1');
        expect(loadExercise).toHaveBeenCalledWith('scale-a');
    });

    it('keeps exercise loading disabled during an active routine and gives a short empty-state guide', () => {
        const loadExercise = vi.fn();
        const { rerender } = render(<StudyReview history={[entry()]} exercises={[{ id: 'scale-a', title: 'Escala mayor' }]}
            routineActive onOpenRecord={vi.fn()} onLoadExercise={loadExercise} />);
        fireEvent.click(screen.getByText('Repasos sugeridos (1)'));
        const loadButton = screen.getByRole('button', { name: 'Rutina activa' });
        expect(loadButton).toHaveProperty('disabled', true);
        fireEvent.click(loadButton);
        expect(loadExercise).not.toHaveBeenCalled();

        rerender(<StudyReview history={[]} exercises={[]} routineActive={false}
            onOpenRecord={vi.fn()} onLoadExercise={loadExercise} />);
        fireEvent.click(screen.getByText('Repasos sugeridos (0)'));
        expect(screen.getByText(/Cuando registres una autoevaluación válida/)).toBeTruthy();
    });

    it('refreshes the clock on history rerender and shows overdue, due today, and upcoming dates', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 0, 7, 12));
        const history = [entry()];
        const props = { exercises: [{ id: 'scale-a', title: 'Escala mayor' }], routineActive: false,
            onOpenRecord: vi.fn(), onLoadExercise: vi.fn() };
        const view = render(<StudyReview {...props} history={history} />);
        fireEvent.click(screen.getByText('Repasos sugeridos (1)'));

        expect(screen.getByText('Escala mayor · Vencida')).toBeTruthy();
        expect(screen.getByText(/Sugerido para 0?6\/0?1\/2026 \(1 día después de la autoevaluación “Difícil” del 0?5\/0?1\/2026\)/)).toBeTruthy();

        vi.setSystemTime(new Date(2026, 0, 6, 12));
        view.rerender(<StudyReview {...props} history={[entry({ notes: 'historial actualizado' })]} />);
        expect(screen.getByText('Escala mayor · Hoy')).toBeTruthy();

        vi.setSystemTime(new Date(2026, 0, 5, 12));
        view.rerender(<StudyReview {...props} history={[entry({ notes: 'historial actualizado otra vez' })]} />);
        expect(screen.getByText('Escala mayor · Próxima')).toBeTruthy();
        view.unmount();

        vi.setSystemTime(new Date(2026, 0, 7, 12));
        render(<StudyReview {...props} history={history} />);
        fireEvent.click(screen.getByText('Repasos sugeridos (1)'));
        expect(screen.getByText('Escala mayor · Vencida')).toBeTruthy();
    });
});
