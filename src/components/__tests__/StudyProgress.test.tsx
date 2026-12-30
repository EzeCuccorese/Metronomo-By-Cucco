import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { LogEntry } from '../../state/routine';
import { StudyProgress } from '../StudyProgress';
import { PracticeDesk } from '../PracticeDesk';
import type { DeskProps } from '../PracticeDesk';

const state = vi.hoisted(() => ({
    goal: null as { metric: 'focus' | 'playing' | 'sessions'; target: number } | null,
    setGoal: vi.fn(),
    openRecord: vi.fn(),
    calculateSessionCount: false,
}));

vi.mock('../../hooks/useStudyGoals', () => ({
    useStudyGoals: () => ({ goal: state.goal, setGoal: state.setGoal }),
}));

vi.mock('../../state/studyGoals', () => ({
    weeklyProgress: vi.fn((entries: LogEntry[], _goal: { metric: 'focus' | 'playing' | 'sessions'; target: number }, now: number) => {
        if (state.calculateSessionCount) {
            const measured = entries.filter(entry => entry.session && entry.date <= now);
            return {
                current: measured.length,
                previous: 0,
                byExercise: measured.length ? [{ id: 'scale', title: 'Escalas mayores', value: measured.length }] : [],
                entryIds: measured.map(entry => entry.id),
            };
        }
        return {
            current: 42,
            previous: 28,
            byExercise: [{ id: 'scale', title: 'Escalas mayores', value: 42 }],
            entryIds: ['log-1', 'log-2'],
        };
    }),
}));

const history: LogEntry[] = [
    { id: 'log-1', exercise: 'scale', date: 1, bpm: 90, notes: '', result: '',
        session: { title: 'Escalas mayores', focusMs: 1_260_000, playingMs: 600_000, elapsedMs: 1_260_000 } },
    { id: 'log-2', exercise: 'scale', date: 2, bpm: 90, notes: '', result: '',
        session: { title: 'Escalas mayores', focusMs: 1_260_000, playingMs: 600_000, elapsedMs: 1_260_000 } },
];

describe('StudyProgress', () => {
    afterEach(() => {
        cleanup();
        state.goal = null;
        state.calculateSessionCount = false;
        state.setGoal.mockReset();
        state.openRecord.mockReset();
        vi.restoreAllMocks();
    });

    it('shows a quiet line and can add an optional goal with a bounded target', () => {
        render(<StudyProgress history={[]} onOpenRecord={state.openRecord} />);
        expect(screen.getByText('Meta semanal sin definir.')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Añadir meta' }));
        fireEvent.change(screen.getByLabelText('Medida de la meta'), { target: { value: 'sessions' } });
        const target = screen.getByLabelText('Sesiones por semana');
        fireEvent.change(target, { target: { value: '1001' } });
        expect(screen.getByRole('button', { name: 'Guardar meta' })).toBeDisabled();
        fireEvent.change(target, { target: { value: '12' } });
        fireEvent.click(screen.getByRole('button', { name: 'Guardar meta' }));
        expect(state.setGoal).toHaveBeenCalledWith({ metric: 'sessions', target: 12 });
    });

    it('summarizes the week and links every contributing measured record', () => {
        state.goal = { metric: 'focus', target: 60 };
        render(<StudyProgress history={history} onOpenRecord={state.openRecord} />);
        fireEvent.click(screen.getByText(/Meta semanal: Foco/));
        expect(screen.getByText(/Esta semana:/)).toHaveTextContent('42 min');
        expect(screen.getByText('Semana anterior: 28 min')).toBeInTheDocument();
        expect(screen.getByText('Escalas mayores: 42 min')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Abrir registro 1 de Escalas mayores' }));
        expect(state.openRecord).toHaveBeenCalledWith('log-1');
        fireEvent.click(screen.getByRole('button', { name: 'Quitar meta' }));
        expect(state.setGoal).toHaveBeenCalledWith(null);
    });

    it('counts newly registered sessions after history changes and excludes future sessions', () => {
        state.goal = { metric: 'sessions', target: 10 };
        state.calculateSessionCount = true;
        const firstNow = new Date(2026, 11, 28, 12).getTime();
        const updatedNow = firstNow + 2 * 60 * 60 * 1000;
        const clock = vi.spyOn(Date, 'now').mockReturnValue(firstNow);
        const { rerender } = render(<StudyProgress history={[]} onOpenRecord={state.openRecord} />);

        clock.mockReturnValue(updatedNow);
        rerender(<StudyProgress history={[
            { ...history[0], id: 'new-session', date: firstNow + 60 * 60 * 1000 },
            { ...history[1], id: 'future-session', date: updatedNow + 60 * 60 * 1000 },
        ]} onOpenRecord={state.openRecord} />);

        fireEvent.click(screen.getByText(/Meta semanal: Sesiones medidas/));
        expect(screen.getByText(/Esta semana:/)).toHaveTextContent('1 sesión');
        expect(screen.getByText('Escalas mayores: 1 sesión')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Abrir registro 1 de Escalas mayores' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Abrir registro 2 de Escalas mayores' })).not.toBeInTheDocument();
    });

    it('edits an existing goal and renders a compact narrow layout container', () => {
        state.goal = { metric: 'playing', target: 80 };
        const { container } = render(<StudyProgress history={history} onOpenRecord={state.openRecord} />);
        const section = screen.getByRole('region', { name: 'Progreso semanal' });
        Object.defineProperty(section, 'clientWidth', { configurable: true, value: 320 });
        fireEvent.click(screen.getByText(/Meta semanal: Reproducción de la app/));
        expect(screen.getByText(/Semana local/)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Editar meta' }));
        expect(screen.getByLabelText('Minutos por semana')).toHaveValue(80);
        expect(container.querySelector('.desk-actions')).toBeInTheDocument();
    });

    it('clears the history filter and scrolls to the selected record without changing the URL', () => {
        state.goal = { metric: 'focus', target: 60 };
        const scrollIntoView = vi.fn();
        Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView });
        const entry = (id: string, exercise: string, title: string): LogEntry => ({
            id, exercise, date: 1_800_000_000_000, bpm: 88, notes: '', result: '',
            session: { title, focusMs: 60_000, playingMs: 0, elapsedMs: 60_000 },
        });
        const props = {
            library: { active: null, items: [{ id: 'scale', title: 'Escalas mayores' }, { id: 'other', title: 'Otro' }] },
            routine: { history: [entry('log-1', 'scale', 'Escalas mayores'), entry('log-2', 'other', 'Otro')],
                historyBlocked: false, log: vi.fn() },
        } as unknown as DeskProps;
        render(<PracticeDesk {...props} />);
        fireEvent.click(screen.getByRole('button', { name: 'Historial' }));
        const filter = screen.getByLabelText('Filtrar historial');
        fireEvent.change(filter, { target: { value: 'other' } });
        fireEvent.click(screen.getByRole('button', { name: 'Abrir registro 1 de Escalas mayores' }));

        expect(filter).toHaveValue('');
        expect(screen.getByText('Escalas mayores · 88 BPM')).toBeInTheDocument();
        expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
        expect(window.location.hash).toBe('');
        expect(document.getElementById('study-log-log-1')).toBeInTheDocument();
    });
});
