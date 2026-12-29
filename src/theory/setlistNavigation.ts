import type { Song } from './setlist';

export interface SongNavigation {
    previous: Song;
    next: Song;
}

export function getSongNavigation(songs: Song[], activeId: string): SongNavigation | undefined {
    if (songs.length < 2) return undefined;
    const index = songs.findIndex(song => song.id === activeId);
    if (index < 0 || songs.slice(index + 1).some(song => song.id === activeId)) return undefined;

    return {
        previous: songs[(index - 1 + songs.length) % songs.length],
        next: songs[(index + 1) % songs.length],
    };
}
