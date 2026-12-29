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
}));

vi.mock('../../hooks/useStudyGoals', () => ({
    useStudyGoals: () => ({ goal: state.goal, setGoal: state.setGoal }),
}));

vi.mock('../../state/studyGoals', () => ({
    weeklyProgress: vi.fn(() => ({
        current: 42,
        previous: 28,
        byExercise: [{ id: 'scale', title: 'Escalas mayores', value: 42 }],
        entryIds: ['log-1', 'log-2'],
    })),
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
        state.setGoal.mockReset();
        state.openRecord.mockReset();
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
