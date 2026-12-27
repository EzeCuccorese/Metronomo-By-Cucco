import { Box, IconButton, MenuItem, Select, Stack, Tooltip, Typography } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import ReplayIcon from '@mui/icons-material/Replay';
import type { NoteGlyphKind } from './NoteGlyph';
import { NoteGlyph } from './NoteGlyph';
import { SEVEN_EIGHT_GROUPINGS, TIME_SIGNATURES } from '../rhythms/patternEditing';

export const UNGROUPED_7_8 = 'Sin agrupar';

interface MeterControlsProps {
    numerator: number;
    denominator: number;
    subdivision: number;
    stepsPerPulse: number;
    pulseOptions: { value: number; label: string; glyph: NoteGlyphKind }[];
    currentTimeSignature: string | undefined;
    grouping: readonly number[] | undefined;
    canRestore: boolean;
    isEmpty: boolean;
    onSubdivisionChange: (stepsPerPulse: number) => void;
    onTimeSignatureChange: (label: string) => void;
    onGroupingChange: (label: string) => void;
    onRestore?: () => void;
    onClear: () => void;
}

export function PatternEditorMeterControls({
    numerator, denominator, subdivision, stepsPerPulse, pulseOptions, currentTimeSignature,
    grouping, canRestore, isEmpty, onSubdivisionChange, onTimeSignatureChange,
    onGroupingChange, onRestore, onClear,
}: MeterControlsProps) {
    return (
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap', minWidth: 0, maxWidth: '100%' }}>
            <Select
                size="small"
                value={Number.isInteger(stepsPerPulse) && pulseOptions.some(option => option.value === stepsPerPulse) ? stepsPerPulse : ''}
                displayEmpty
                onChange={event => onSubdivisionChange(Number(event.target.value))}
                slotProps={{ input: { 'aria-label': 'Subdivisión' } }}
                sx={{ bgcolor: 'rgba(255,255,255,0.05)', fontSize: '0.8rem', minWidth: 120 }}
                renderValue={value => {
                    const option = pulseOptions.find(candidate => candidate.value === value);
                    return option ? (
                        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                            <NoteGlyph kind={option.glyph} size={16} />
                            <span>{option.label}</span>
                        </Stack>
                    ) : `${subdivision} pasos`;
                }}
            >
                {pulseOptions.map(option => (
                    <MenuItem key={option.value} value={option.value}>
                        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                            <Box sx={{ minWidth: 24, display: 'flex', justifyContent: 'center' }}>
                                <NoteGlyph kind={option.glyph} size={18} />
                            </Box>
                            <Typography variant="body2">{option.label}</Typography>
                        </Stack>
                    </MenuItem>
                ))}
            </Select>
            <Select
                size="small"
                value={currentTimeSignature ?? ''}
                displayEmpty
                renderValue={value => value || `${numerator}/${denominator}`}
                onChange={event => onTimeSignatureChange(event.target.value)}
                slotProps={{ input: { 'aria-label': 'Compás' } }}
                sx={{ width: 84, bgcolor: 'rgba(255,255,255,0.05)' }}
            >
                {TIME_SIGNATURES.map(signature => <MenuItem key={signature.label} value={signature.label}>{signature.label}</MenuItem>)}
            </Select>
            {numerator === 7 && denominator === 8 && (
                <Select
                    size="small"
                    value={grouping?.join('+') ?? UNGROUPED_7_8}
                    onChange={event => onGroupingChange(event.target.value)}
                    slotProps={{ input: { 'aria-label': 'Agrupación de 7/8' } }}
                    data-testid="meter-grouping"
                    sx={{ minWidth: 112, bgcolor: 'rgba(255,255,255,0.05)' }}
                >
                    <MenuItem key={UNGROUPED_7_8} value={UNGROUPED_7_8}>{UNGROUPED_7_8}</MenuItem>
                    {SEVEN_EIGHT_GROUPINGS.map(option => <MenuItem key={option.label} value={option.label}>{option.label}</MenuItem>)}
                </Select>
            )}
            {canRestore && (
                <Tooltip title="Restaurar el ritmo original">
                    <IconButton size="small" onClick={onRestore} aria-label="Restaurar ritmo original"><ReplayIcon sx={{ fontSize: 18 }} /></IconButton>
                </Tooltip>
            )}
            <Tooltip title="Borrar todo el patrón">
                <span>
                    <IconButton size="small" color="error" onClick={onClear} disabled={isEmpty} aria-label="Borrar patrón" sx={{ ml: 0.5, opacity: 0.7 }}><DeleteIcon sx={{ fontSize: 18 }} /></IconButton>
                </span>
            </Tooltip>
        </Box>
    );
}
