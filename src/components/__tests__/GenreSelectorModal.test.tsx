import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { GenreSelectorModal } from '../GenreSelectorModal';
import { PlaybackContext } from '../../state/PlaybackContext';
import { createPlaybackStore } from '../../state/playbackStore';
import { PRESET_PATTERNS } from '../../rhythms/RhythmPatterns';
import type { RhythmPattern } from '../../rhythms/RhythmPatterns';

function renderLibrary({ isPlaying = false, selectedPatternId = 'rock_basic', queuedPatternId, overrides = {} }: {
  isPlaying?: boolean;
  selectedPatternId?: string;
  queuedPatternId?: string | null;
  overrides?: Record<string, RhythmPattern>;
} = {}) {
  const store = createPlaybackStore();
  store.update({ queuedPatternId });
  const onClose = vi.fn();
  const onSelectPattern = vi.fn();
  const result = render(
    <PlaybackContext.Provider value={store}>
      <GenreSelectorModal
        open
        onClose={onClose}
        selectedPatternId={selectedPatternId}
        isPlaying={isPlaying}
        onSelectPattern={onSelectPattern}
        overrides={overrides}
      />
    </PlaybackContext.Provider>
  );
  return { ...result, onClose, onSelectPattern };
}

describe('GenreSelectorModal', () => {
  afterEach(cleanup);

  it('shows catalog details, arrangement availability, and selected or queued state', () => {
    renderLibrary({ queuedPatternId: 'bossa_nova' });

    const selectedRock = screen.getByRole('button', { name: /Rock.*Activo.*Rock Estándar.*4\/4.*Agrupación/ });
    expect(selectedRock).toHaveAttribute('aria-pressed', 'true');
    const selectedRockName = selectedRock.textContent ?? '';
    expect(selectedRockName.match(/Rock Estándar/g)).toHaveLength(1);
    expect(selectedRockName.match(/4\/4/g)).toHaveLength(1);
    expect(selectedRockName.match(/Base rítmica/g)).toHaveLength(1);
    expect(screen.getByTestId('genre-card-bossa_nova')).toHaveTextContent('En cola');
    expect(screen.getByTestId('genre-card-bossa_nova').textContent?.match(/4\/4/g)).toHaveLength(1);
    expect(screen.getByTestId('genre-card-samba').querySelector('.genre-style-status')).toBeNull();
    expect(screen.getByTestId('genre-card-samba').textContent?.match(/Base rítmica/g)).toHaveLength(1);
    expect(screen.getByTestId('genre-card-zamba')).toHaveTextContent('Arreglo disponible. Esta opción carga solo la base.');
    expect(screen.getByTestId('genre-card-chacarera')).toHaveTextContent('Agrupación3+3');
    expect(screen.getByTestId('genre-card-chacarera')).toHaveTextContent('Tempo sugerido138 BPM');
    expect(screen.getByTestId('genre-card-chacarera')).toHaveTextContent('Bombo legüero · Palmas');
  });

  it('searches aliases and instruments, then clears the query while keeping focus', () => {
    renderLibrary();
    const search = screen.getByRole('searchbox', { name: 'Buscar estilos' });
    fireEvent.change(search, { target: { value: 'trunca' } });

    expect(screen.getByTestId('genre-card-chacarera_trunca')).toBeInTheDocument();
    expect(screen.queryByTestId('genre-card-rock_basic')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Borrar búsqueda' }));
    expect(search).toHaveValue('');
    expect(search).toHaveFocus();

    fireEvent.change(search, { target: { value: 'bombo legüero' } });
    expect(screen.getByTestId('genre-card-zamba')).toBeInTheDocument();
  });

  it('filters by family and offers a useful empty state with reset', () => {
    renderLibrary();
    fireEvent.change(screen.getByLabelText('Filtrar por familia'), { target: { value: 'Música brasileña' } });
    expect(screen.getByTestId('genre-card-samba')).toBeInTheDocument();
    expect(screen.getByTestId('genre-card-bossa_nova')).toBeInTheDocument();
    expect(screen.queryByTestId('genre-card-rock_basic')).not.toBeInTheDocument();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar estilos' }), { target: { value: 'inexistente' } });
    expect(screen.getByTestId('genre-empty-state')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
    expect(screen.getByTestId('genre-card-rock_basic')).toBeInTheDocument();
  });

  it('keeps the existing select and queue flow, including keyboard activation', () => {
    const { onClose, onSelectPattern } = renderLibrary({ isPlaying: true });
    const card = screen.getByTestId('genre-card-samba');
    card.focus();
    fireEvent.keyDown(card, { key: 'Enter' });
    fireEvent.click(card);

    expect(onSelectPattern).toHaveBeenCalledWith('samba');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows the saved effective pattern and labels the active card action as restoring factory data', () => {
    const zamba = PRESET_PATTERNS.find(pattern => pattern.id === 'zamba');
    if (!zamba) throw new Error('Zamba preset missing');
    const savedZamba: RhythmPattern = {
      ...zamba,
      timeSignature: [4, 4],
      subdivision: 16,
      instruments: ['kick'],
      steps: [{ step: 1, instrument: 'kick', velocity: 1 }],
    };

    const saved = renderLibrary({ overrides: { zamba: savedZamba } });
    const savedCard = screen.getByTestId('genre-card-zamba');
    expect(savedCard).toHaveTextContent('Mi edición');
    expect(savedCard.textContent?.match(/4\/4/g)).toHaveLength(1);
    expect(savedCard).toHaveTextContent('Bombo');
    expect(savedCard.textContent?.match(/Zamba/g)).toHaveLength(1);
    fireEvent.click(savedCard);
    expect(saved.onSelectPattern).toHaveBeenCalledWith('zamba');
    expect(saved.onClose).toHaveBeenCalledOnce();

    cleanup();
    const restore = renderLibrary({ selectedPatternId: 'zamba', overrides: { zamba: savedZamba } });
    const restoreCard = screen.getByRole('button', { name: /Restaurar original/ });
    expect(restoreCard).toHaveAttribute('aria-pressed', 'true');
    expect(restoreCard.textContent?.match(/3\/4/g)).toHaveLength(1);
    expect(restoreCard).toHaveTextContent('Bombo legüero');
    expect(restoreCard.textContent).not.toContain('Mi edición');
    fireEvent.click(restoreCard);
    expect(restore.onSelectPattern).toHaveBeenCalledWith('zamba');
    expect(restore.onClose).toHaveBeenCalledOnce();
  });
});
