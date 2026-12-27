import { Box, Divider, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import BackspaceIcon from '@mui/icons-material/Backspace';
import EditIcon from '@mui/icons-material/Edit';
import CircleIcon from '@mui/icons-material/Circle';
import CircleOutlinedIcon from '@mui/icons-material/CircleOutlined';

type InstrumentFilter = 'used' | 'all' | 'drums' | 'latino';
type EditTool = 'ghost' | 'piano' | 'pen' | 'forte' | 'accent' | 'eraser';
type Modifier = 'open' | 'closed';

interface InstrumentControlsProps {
    activeFilter: InstrumentFilter;
    selectedTool: EditTool;
    selectedModifier: Modifier;
    onFilterChange: (filter: InstrumentFilter) => void;
    onToolChange: (tool: EditTool) => void;
    onModifierChange: (modifier: Modifier) => void;
}

export function PatternEditorInstrumentControls({
    activeFilter, selectedTool, selectedModifier,
    onFilterChange, onToolChange, onModifierChange,
}: InstrumentControlsProps) {
    return (
        <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center', minWidth: 0, maxWidth: '100%' }}>
            <ToggleButtonGroup value={activeFilter} exclusive onChange={(_, value) => value && onFilterChange(value)} size="small" aria-label="Filtrar instrumentos" sx={{ bgcolor: 'rgba(255,255,255,0.05)' }}>
                <ToggleButton value="used">En uso</ToggleButton>
                <ToggleButton value="all">Todos</ToggleButton>
                <ToggleButton value="drums">Batería</ToggleButton>
                <ToggleButton value="latino">Latino</ToggleButton>
            </ToggleButtonGroup>
            <Divider orientation="vertical" flexItem sx={{ display: { xs: 'none', sm: 'block' } }} />
            <ToggleButtonGroup
                value={selectedTool}
                exclusive
                onChange={(_, value) => value && onToolChange(value)}
                size="small"
                aria-label="Intensidad"
                sx={{ bgcolor: 'rgba(255,255,255,0.05)', '& .Mui-selected': { bgcolor: 'primary.main !important', color: 'white !important' } }}
            >
                <ToggleButton value="ghost" aria-label="Ghost (pp)" title="Ghost (pp)"><Typography variant="caption" sx={{ fontSize: '0.6rem' }}>pp</Typography></ToggleButton>
                <ToggleButton value="piano" aria-label="Piano (p)" title="Piano (p)"><Typography variant="caption">p</Typography></ToggleButton>
                <ToggleButton value="pen" aria-label="Normal (mf)" title="Normal (mf)"><EditIcon sx={{ fontSize: 14 }} /></ToggleButton>
                <ToggleButton value="forte" aria-label="Forte (f)" title="Forte (f)"><Typography variant="button">f</Typography></ToggleButton>
                <ToggleButton value="accent" aria-label="Acento (ff)" title="Acento (ff)"><Typography variant="button" sx={{ fontWeight: 'bold' }}>ff</Typography></ToggleButton>
                <ToggleButton value="eraser" aria-label="Goma de borrar" title="Goma / Borrar"><BackspaceIcon sx={{ fontSize: 14 }} /></ToggleButton>
            </ToggleButtonGroup>
            <Divider orientation="vertical" flexItem sx={{ display: { xs: 'none', sm: 'block' } }} />
            <Box sx={{ bgcolor: 'rgba(255,255,255,0.05)', borderRadius: 1, p: 0.2, display: 'flex' }}>
                <ToggleButtonGroup
                    value={selectedModifier}
                    exclusive
                    onChange={(_, value) => value && onModifierChange(value)}
                    size="small"
                    aria-label="Articulación"
                    sx={{ '& .Mui-selected': { bgcolor: 'secondary.main !important', color: 'white !important' } }}
                >
                    <Tooltip title="Cerrado / Parche / Bordonas ON">
                        <ToggleButton value="closed" aria-label="Cerrado o parche"><CircleIcon sx={{ fontSize: 8 }} /></ToggleButton>
                    </Tooltip>
                    <Tooltip title="Abierto / Aro / Bordonas OFF">
                        <ToggleButton value="open" aria-label="Abierto o aro"><CircleOutlinedIcon sx={{ fontSize: 12 }} /></ToggleButton>
                    </Tooltip>
                </ToggleButtonGroup>
            </Box>
        </Box>
    );
}
