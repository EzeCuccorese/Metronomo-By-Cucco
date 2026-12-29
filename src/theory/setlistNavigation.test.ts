import { describe, expect, it } from 'vitest';
import { getSongNavigation } from './setlistNavigation';
import type { Song } from './setlist';

const songs: Song[] = [
    { id: 'one', title: 'Uno', chart: 'A | C', rhythm: 'zamba', bpm: 90, shift: 0 },
    { id: 'two', title: 'Dos', chart: 'A | D', rhythm: 'zamba', bpm: 100, shift: 0 },
    { id: 'three', title: 'Tres', chart: 'A | E', rhythm: 'zamba', bpm: 110, shift: 0 },
];

describe('getSongNavigation', () => {
    it('follows the current order and wraps around by stable active ID', () => {
        const reordered = [songs[2], songs[0], songs[1]];

        expect(getSongNavigation(reordered, 'one')).toEqual({ previous: songs[2], next: songs[1] });
        expect(getSongNavigation(reordered, 'three')).toEqual({ previous: songs[1], next: songs[0] });
    });

    it('returns no navigation for an absent or ambiguous ID or a short list', () => {
        expect(getSongNavigation(songs, 'missing')).toBeUndefined();
        expect(getSongNavigation([songs[0], { ...songs[1], id: 'one' }], 'one')).toBeUndefined();
        expect(getSongNavigation([songs[0]], 'one')).toBeUndefined();
        expect(getSongNavigation([], 'one')).toBeUndefined();
    });
});
