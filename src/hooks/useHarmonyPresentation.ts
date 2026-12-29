import { usePersistentState } from './usePersistentState';
import { isBoolean } from '../state/storage';

export const SHOW_UPCOMING_CHORD_KEY = 'ui.showUpcomingChord.v1';

/** Shared display preference; kept outside harmony and playback state. */
export function useShowUpcomingChord() {
    return usePersistentState(SHOW_UPCOMING_CHORD_KEY, true, isBoolean);
}
