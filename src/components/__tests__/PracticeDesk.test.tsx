import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PracticeDesk } from '../PracticeDesk';
import type { DeskProps } from '../PracticeDesk';
import type { SessionSnapshot } from '../../state/routine';

const snapshot: SessionSnapshot = {
    title: 'Estudio histórico',
    focusMs: 125_000,
    playingMs: 80_000,
    elapsedMs: 150_000,
};

function props(overrides: Partial<DeskProps> = {}) {
    const takeSession = vi.fn(() => snapshot);
    const log = vi.fn(() => { takeSession(); });
    const base = {
        library: {
            active: { id: 'exercise-1', title: 'Título actual' },
            items: [{ id: 'exercise-1', title: 'Título actual' }],
            bpm: 96,
            session: snapshot,
            takeSession,
        },
        routine: { history: [], historyBlocked: false, log },
    } as unknown as DeskProps;
    return { value: { ...base, ...overrides }, takeSession, log };
}

describe('PracticeDesk session history', () => {
    afterEach(cleanup);

    it('records one taken snapshot with the manual self rating and notes', () => {
        const { value, takeSession, log } = props();
        render(<PracticeDesk {...value} />);
        fireEvent.click(screen.getByRole('button', { name: 'Historial' }));
        fireEvent.change(screen.getByLabelText('Notas personales'), { target: { value: 'Revisar el cierre' } });
        fireEvent.click(screen.getByRole('button', { name: 'Registrar avance' }));
        fireEvent.click(screen.getByRole('button', { name: 'Registrar avance' }));

        expect(takeSession).toHaveBeenCalledTimes(1);
        expect(log).toHaveBeenCalledWith('exercise-1', 'En proceso', 'Revisar el cierre');
        expect(screen.getByText('Foco activo: 2:05')).toBeInTheDocument();
        expect(screen.getByText('Reproducción de la app: 1:20')).toBeInTheDocument();
        expect(screen.getByText('Tiempo total observado: 2:30')).toBeInTheDocument();
        expect(log).toHaveBeenCalledTimes(1);
    });

    it('uses the historical title and displays all saved measures', () => {
        const { value } = props({
            library: {
                active: null,
                items: [{ id: 'exercise-1', title: 'Renamed exercise' }],
            } as unknown as DeskProps['library'],
            routine: {
                history: [{
                    id: 'log-1', exercise: 'exercise-1', date: 1_800_000_000_000,
                    bpm: 96, result: 'Difícil', notes: 'Despacio', session: snapshot,
                }],
            } as unknown as DeskProps['routine'],
        });
        render(<PracticeDesk {...value} />);
        fireEvent.click(screen.getByRole('button', { name: 'Historial' }));

        expect(screen.getByText('Estudio histórico · 96 BPM')).toBeInTheDocument();
        expect(screen.queryByText('Renamed exercise · 96 BPM')).toBeNull();
        expect(screen.getByText('Foco activo: 2:05')).toBeInTheDocument();
        expect(screen.getByText('Reproducción de la app: 1:20')).toBeInTheDocument();
        expect(screen.getByText('Tiempo total observado: 2:30')).toBeInTheDocument();
    });

    it('labels automatic entries without a personal rating', () => {
        const { value } = props({
            library: { active: null, items: [] } as unknown as DeskProps['library'],
            routine: {
                history: [{ id: 'auto', exercise: 'exercise-1', date: 1_800_000_000_000,
                    bpm: 96, result: '', notes: '', session: snapshot }],
            } as unknown as DeskProps['routine'],
        });
        render(<PracticeDesk {...value} />);
        fireEvent.click(screen.getByRole('button', { name: 'Historial' }));
        expect(screen.getByText(/Sin autoevaluación/)).toBeInTheDocument();
    });

    it('allows a changed self rating immediately after saving', () => {
        const { value, log } = props();
        render(<PracticeDesk {...value} />);
        fireEvent.click(screen.getByRole('button', { name: 'Historial' }));
        fireEvent.click(screen.getByRole('button', { name: 'Registrar avance' }));
        fireEvent.change(screen.getByLabelText('Autoevaluación personal'), { target: { value: 'Dominado' } });
        fireEvent.click(screen.getByRole('button', { name: 'Registrar avance' }));

        expect(log).toHaveBeenCalledTimes(2);
        expect(log).toHaveBeenLastCalledWith('exercise-1', 'Dominado', '');
    });

    it('shows the recovery warning and prevents recording when history backup failed', () => {
        const blockedLog = vi.fn();
        const { value } = props({
            routine: { history: [], historyBlocked: true, log: blockedLog } as unknown as DeskProps['routine'],
        });
        render(<PracticeDesk {...value} />);
        fireEvent.click(screen.getByRole('button', { name: 'Historial' }));

        expect(screen.getByRole('alert')).toHaveTextContent(/No se pudo respaldar el historial dañado/);
        expect(screen.getByRole('button', { name: 'Registrar avance' })).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: 'Registrar avance' }));
        expect(blockedLog).not.toHaveBeenCalled();
        expect(screen.getByText(/Cargá un ejercicio y registrá cómo te salió/)).toBeInTheDocument();
    });
});
