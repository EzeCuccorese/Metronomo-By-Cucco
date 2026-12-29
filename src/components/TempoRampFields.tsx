import {
    Box,
    Collapse,
    FormControl,
    FormControlLabel,
    MenuItem,
    Select,
    Stack,
    Switch,
    TextField,
    Typography,
} from '@mui/material';
import type { TempoRamp } from '../theory/setlist';

interface TempoRampFieldsProps {
    startBpm: number;
    value?: TempoRamp;
    onChange: (value?: TempoRamp) => void;
    error?: string;
}

const defaultRamp: TempoRamp = {
    targetBpm: 120,
    barsPerStep: 4,
    bpmIncrement: 5,
    mode: 'linear',
};

export function TempoRampFields({ startBpm, value, onChange, error }: TempoRampFieldsProps) {
    const update = (patch: Partial<TempoRamp>) => onChange({ ...(value ?? defaultRamp), ...patch });

    return (
        <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, px: 1, minWidth: 0 }}>
            <FormControlLabel
                sx={{ ml: 0 }}
                control={
                    <Switch
                        checked={!!value}
                        onChange={event => onChange(event.target.checked ? { ...(value ?? defaultRamp) } : undefined)}
                    />
                }
                label={<Typography sx={{ fontWeight: 700 }}>Rampa de tempo</Typography>}
            />
            <Collapse in={!!value}>
                {value && <Box sx={{ pb: 1.5, minWidth: 0 }}>
                <Stack spacing={1.5}>
                    <Typography variant="body2">Inicio: {startBpm} BPM</Typography>
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 1.5, sm: 1 }} useFlexGap sx={{ flexWrap: 'wrap', minWidth: 0 }}>
                        <TextField sx={{ flex: { xs: '0 0 auto', sm: '1 1 150px' }, minWidth: { xs: 0, sm: 150 }, width: { xs: '100%', sm: 'auto' } }} label="Destino (BPM)" type="number" size="small" value={value.targetBpm}
                            slotProps={{ htmlInput: { min: 30, max: 300, step: 1 } }}
                            onChange={event => update({ targetBpm: Number(event.target.value) })} />
                        <TextField sx={{ flex: { xs: '0 0 auto', sm: '1 1 150px' }, minWidth: { xs: 0, sm: 150 }, width: { xs: '100%', sm: 'auto' } }} label="Cada (compases)" type="number" size="small" value={value.barsPerStep}
                            slotProps={{ htmlInput: { min: 1, max: 64, step: 1 } }}
                            onChange={event => update({ barsPerStep: Number(event.target.value) })} />
                        <TextField sx={{ flex: { xs: '0 0 auto', sm: '1 1 150px' }, minWidth: { xs: 0, sm: 150 }, width: { xs: '100%', sm: 'auto' } }} label="Incremento (BPM)" type="number" size="small" value={value.bpmIncrement}
                            slotProps={{ htmlInput: { min: 1, max: 50, step: 1 } }}
                            onChange={event => update({ bpmIncrement: Number(event.target.value) })} />
                        <FormControl size="small" sx={{ flex: { xs: '0 0 auto', sm: '1 1 150px' }, minWidth: { xs: 0, sm: 150 }, width: { xs: '100%', sm: 'auto' } }}>
                            <Select aria-label="Modo de rampa" value={value.mode} fullWidth
                                onChange={event => update({ mode: event.target.value })}>
                                <MenuItem value="linear">Lineal</MenuItem>
                                <MenuItem value="resistance_loop">Resistencia</MenuItem>
                            </Select>
                        </FormControl>
                    </Stack>
                    {error && <Typography role="alert" color="error">{error}</Typography>}
                </Stack>
                </Box>}
            </Collapse>
        </Box>
    );
}
