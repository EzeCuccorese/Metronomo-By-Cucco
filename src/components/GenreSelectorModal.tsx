import React, { useMemo, useRef, useState } from 'react';
import {
  Box,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  Typography,
  ButtonBase
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import SearchIcon from '@mui/icons-material/Search';
import ClearIcon from '@mui/icons-material/Clear';
import { STYLE_CATALOG, filterStyles } from '../rhythms/styleCatalog';
import type { RhythmPattern } from '../rhythms/RhythmPatterns';
import { usePlayback } from '../state/PlaybackContext';
import './GenreSelectorModal.css';

interface StyleCardProps {
  entry: (typeof STYLE_CATALOG)[number];
  isSelected: boolean;
  isQueued: boolean;
  onSelect: () => void;
}

const getStyleStatus = (edition: 'saved' | 'restore' | undefined, isSelected: boolean, isQueued: boolean): string | null => {
  if (edition === 'restore') return 'Restaurar original';
  if (isQueued) return 'En cola';
  if (isSelected) return 'Activo';
  return null;
};

const StyleCardDetails: React.FC<{ entry: (typeof STYLE_CATALOG)[number] }> = ({ entry }) => {
  const variants = entry.variantIds
    .map(id => STYLE_CATALOG.find(style => style.pattern.id === id)?.pattern.name)
    .filter((name): name is string => Boolean(name));

  return (
    <span className="genre-style-details">
      <span className="genre-style-kind">
        {entry.kind}{entry.edition === 'saved' ? ' · Mi edición' : ''}
      </span>
      <span className="genre-style-facts">
        <span><strong>Agrupación</strong>{entry.grouping}</span>
        <span><strong>Tempo sugerido</strong>{entry.pattern.recommendedTempo ?? '—'} BPM</span>
      </span>
      <span className="genre-style-instruments">
        <strong>Instrumentos</strong>
        <span>{entry.instruments.join(' · ') || 'No especificados'}</span>
      </span>
      {entry.arrangementAvailable && (
        <span className="genre-style-arrangement">
          Arreglo disponible. Esta opción carga solo la base.
        </span>
      )}
      {variants.length > 0 && (
        <span className="genre-style-variants">Variantes: {variants.join(' · ')}</span>
      )}
    </span>
  );
};

const StyleCard: React.FC<StyleCardProps> = ({ entry, isSelected, isQueued, onSelect }) => {
  const { pattern } = entry;
  const status = getStyleStatus(entry.edition, isSelected, isQueued);

  return (
    <ButtonBase
      focusRipple
      className={`genre-style-card${isSelected ? ' is-selected' : ''}`}
      aria-pressed={isSelected}
      data-testid={`genre-card-${pattern.id}`}
      onClick={onSelect}
    >
      <span className="genre-style-art">
        <img src={pattern.coverImage || '/genres/genre_rock.webp'} alt="" loading="lazy" />
        <span className="genre-style-art-shade" />
        <span className="genre-style-family">{entry.family}</span>
        {status && <span className="genre-style-status">{status}</span>}
        <span className="genre-style-art-caption">
          <span>{pattern.name}</span>
          <span>{pattern.timeSignature[0]}/{pattern.timeSignature[1]}</span>
        </span>
      </span>
      <StyleCardDetails entry={entry} />
    </ButtonBase>
  );
};

export interface GenreSelectorModalProps {
  open: boolean;
  onClose: () => void;
  selectedPatternId: string;
  isPlaying: boolean;
  onSelectPattern: (patternId: string) => void;
  overrides?: Record<string, RhythmPattern>;
}

export const GenreSelectorModal: React.FC<GenreSelectorModalProps> = ({
  open,
  onClose,
  selectedPatternId,
  isPlaying,
  onSelectPattern,
  overrides = {}
}) => {
  const queuedPatternId = usePlayback(s => s.queuedPatternId);
  const [query, setQuery] = useState('');
  const [family, setFamily] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const families = useMemo(() => [...new Set(STYLE_CATALOG.map(style => style.family))], []);
  const styles = filterStyles(query, family, overrides, selectedPatternId);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="md"
      fullWidth
      aria-labelledby="genre-library-title"
      slotProps={{ paper: { className: 'genre-library-paper' } }}
    >
      <DialogTitle className="genre-library-heading">
        <Box>
          <Typography id="genre-library-title" variant="h6" component="h2" className="genre-library-title">
            Biblioteca de estilos
          </Typography>
        </Box>
        <IconButton onClick={onClose} aria-label="Cerrar biblioteca" className="genre-library-close">
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers className="genre-library-content">
        <Box className="genre-library-tools">
          <label className="genre-library-search">
            <SearchIcon aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="Buscar estilo"
              aria-label="Buscar estilos"
              data-testid="genre-search"
            />
            {query && (
              <IconButton
                size="small"
                aria-label="Borrar búsqueda"
                onClick={() => {
                  setQuery('');
                  searchRef.current?.focus();
                }}
                className="genre-library-clear"
              >
                <ClearIcon fontSize="small" />
              </IconButton>
            )}
          </label>
          <label className="genre-library-family-label">
            <span>Familia</span>
            <select
              aria-label="Filtrar por familia"
              value={family}
              onChange={event => setFamily(event.target.value)}
              data-testid="genre-family-filter"
            >
              <option value="">Todas</option>
              {families.map(option => <option key={option} value={option}>{option}</option>)}
            </select>
          </label>
        </Box>

        <Typography className="genre-library-count" aria-live="polite">
          {styles.length} {styles.length === 1 ? 'estilo' : 'estilos'}
        </Typography>

        {styles.length === 0 ? (
          <Box className="genre-library-empty" data-testid="genre-empty-state">
            <SearchIcon aria-hidden="true" />
            <Typography variant="h6">No encontramos estilos</Typography>
            <Typography variant="body2">Prueba con otro nombre, alias o familia.</Typography>
            <button type="button" onClick={() => { setQuery(''); setFamily(''); }}>
              Limpiar filtros
            </button>
          </Box>
        ) : (
          <Box className="genre-library-grid">
            {styles.map(entry => (
              <StyleCard
                key={entry.pattern.id}
                entry={entry}
                isSelected={selectedPatternId === entry.pattern.id}
                isQueued={queuedPatternId === entry.pattern.id}
                onSelect={() => {
                  onSelectPattern(entry.pattern.id);
                  if (!isPlaying) onClose();
                }}
              />
            ))}
          </Box>
        )}
      </DialogContent>
    </Dialog>
  );
};
