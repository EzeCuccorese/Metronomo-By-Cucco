import { describe, it, expect } from 'vitest';
import { buildPianoSegment, isPianoStyle } from './pianoAccompaniment';
import { DEFAULT_PERFORMANCE } from './bandPerformance';

const C = ['C4', 'E4', 'G4'];
const G = ['G4', 'B4', 'D5'];

describe('piano accompaniment', () => {
    it('recognises the piano styles', () => {
        expect(isPianoStyle('piano')).toBe(true);
        expect(isPianoStyle('piano_arpeggio')).toBe(true);
        expect(isPianoStyle('pad')).toBe(false);
    });

    it("'piano': bass on the downbeat and the chord on every beat (4/4 half bar)", () => {
        const { notes, voicing } = buildPianoSegment('piano', { chord: C, previous: [], duration: 1, beats: 2, pulsesPerBeat: 2 });
        expect(voicing).toEqual([60, 64, 67]);
        const bass = notes.filter(n => n.midi < 48);
        expect(bass).toEqual([{ midi: 36, offset: 0, duration: 0.95, velocity: 0.72 }]);
        const chordHits = Array.from(new Set(notes.filter(n => n.midi >= 48).map(n => n.offset)));
        expect(chordHits).toEqual([0, 0.5]);
        // Downbeat accented.
        expect(notes.find(n => n.midi === 60 && n.offset === 0)!.velocity).toBeGreaterThan(notes.find(n => n.midi === 60 && n.offset === 0.5)!.velocity);
    });

    it("'piano' in 3/4 hits the chord on the three beats", () => {
        const { notes } = buildPianoSegment('piano', { chord: C, previous: [], duration: 1.5, beats: 3, pulsesPerBeat: 2 });
        expect(Array.from(new Set(notes.filter(n => n.midi >= 48).map(n => n.offset)))).toEqual([0, 0.5, 1]);
    });

    it('voice-leads the next chord from the previous voicing', () => {
        const first = buildPianoSegment('piano', { chord: C, previous: [], duration: 1, beats: 2, pulsesPerBeat: 2 });
        const second = buildPianoSegment('piano', { chord: G, previous: first.voicing, duration: 1, beats: 2, pulsesPerBeat: 2 });
        // G major near C major: G4 stays, B3 and D4 instead of B4/D5.
        expect(second.voicing).toEqual([59, 62, 67]);
        // The bass still plays the root low.
        expect(second.notes[0].midi).toBe(43);
    });

    it("'piano_arpeggio' walks the chord on every pulse, triplet feel in compound meters", () => {
        const simple = buildPianoSegment('piano_arpeggio', { chord: C, previous: [], duration: 1, beats: 2, pulsesPerBeat: 2 });
        expect(simple.notes.map(n => n.offset)).toEqual([0, 0.25, 0.5, 0.75]);
        expect(simple.notes.map(n => n.midi)).toEqual([36, 60, 64, 67]);
        // Notes ring until the end of the segment (pedal).
        simple.notes.slice(1).forEach(n => expect(n.offset + n.duration).toBeCloseTo(1, 9));

        const compound = buildPianoSegment('piano_arpeggio', { chord: C, previous: [], duration: 0.75, beats: 1, pulsesPerBeat: 3 });
        expect(compound.notes.map(n => n.offset)).toEqual([0, 0.25, 0.5]);

        const long = buildPianoSegment('piano_arpeggio', { chord: C, previous: [], duration: 2, beats: 4, pulsesPerBeat: 2 });
        expect(long.notes.slice(1).map(n => n.midi)).toEqual([60, 64, 67, 72, 67, 64, 60]);
    });

    it('arpeggiates a single-note chord with its octave, and plays it as a block on a single pulse', () => {
        const one = buildPianoSegment('piano_arpeggio', { chord: ['A3'], previous: [], duration: 1, beats: 2, pulsesPerBeat: 2 });
        expect(one.notes.slice(1).map(n => n.midi)).toEqual([57, 69, 57]);
        const block = buildPianoSegment('piano_arpeggio', { chord: C, previous: [], duration: 1, beats: 1, pulsesPerBeat: 1 });
        expect(block.notes.map(n => n.midi)).toEqual([36, 60, 64, 67]);
    });

    it('keeps the bass in the low register for high and very low roots', () => {
        expect(buildPianoSegment('piano', { chord: ['C6'], previous: [], duration: 1, beats: 1, pulsesPerBeat: 2 }).notes[0].midi).toBe(36);
        expect(buildPianoSegment('piano', { chord: ['A1'], previous: [], duration: 1, beats: 1, pulsesPerBeat: 2 }).notes[0].midi).toBe(45);
    });

    it('ignores invalid chords', () => {
        expect(buildPianoSegment('piano', { chord: ['X9'], previous: [60], duration: 1, beats: 2, pulsesPerBeat: 2 })).toEqual({ notes: [], voicing: [60] });
    });

    describe('band styles on bar grid', () => {
        const pianoOffsets = (res: ReturnType<typeof buildPianoSegment>) =>
            Array.from(new Set(res.notes.map(n => n.offset)));
        const bassOffsets = (res: ReturnType<typeof buildPianoSegment>) =>
            (res.bassLine ?? []).map(n => n.offset);

        it('zamba 3/4: whole bar matches 2+1 and 1+2 splits with clipped durations', () => {
            const whole = buildPianoSegment('band_zamba', {
                chord: C, previous: [], duration: 3, beats: 3, barBeats: 3, barBeatOffset: 0, timeSignature: [3, 4], pulsesPerBeat: 2,
            });
            expect(bassOffsets(whole)).toEqual([0, 1, 2]);
            expect(pianoOffsets(whole)).toEqual([0, 1.5, 2.5]);
            expect(whole.bassLine!.map(n => n.midi)).toEqual([36, 36, 43]);

            // 2 + 1
            const s2a = buildPianoSegment('band_zamba', {
                chord: C, previous: [], duration: 2, beats: 2, barBeats: 3, barBeatOffset: 0, timeSignature: [3, 4], pulsesPerBeat: 2,
            });
            const s1b = buildPianoSegment('band_zamba', {
                chord: G, previous: s2a.voicing, duration: 1, beats: 1, barBeats: 3, barBeatOffset: 2, timeSignature: [3, 4], pulsesPerBeat: 2,
            });
            expect([...bassOffsets(s2a), ...bassOffsets(s1b).map(t => 2 + t)]).toEqual([0, 1, 2]);
            expect([...pianoOffsets(s2a), ...pianoOffsets(s1b).map(t => 2 + t)]).toEqual([0, 1.5, 2.5]);
            // Piano attack at beat 1.5 is clipped at beat 2.
            expect(Math.max(...s2a.notes.map(n => n.offset + n.duration))).toBeCloseTo(2, 9);
            // Bass on beat 3 (offset 2) keeps its bar role (fifth of G = D2 = 38).
            expect(s1b.bassLine!.map(n => n.midi)).toEqual([38]);

            // 1 + 2
            const s1a = buildPianoSegment('band_zamba', {
                chord: C, previous: [], duration: 1, beats: 1, barBeats: 3, barBeatOffset: 0, timeSignature: [3, 4], pulsesPerBeat: 2,
            });
            const s2b = buildPianoSegment('band_zamba', {
                chord: G, previous: s1a.voicing, duration: 2, beats: 2, barBeats: 3, barBeatOffset: 1, timeSignature: [3, 4], pulsesPerBeat: 2,
            });
            expect([...bassOffsets(s1a), ...bassOffsets(s2b).map(t => 1 + t)]).toEqual([0, 1, 2]);
            expect([...pianoOffsets(s1a), ...pianoOffsets(s2b).map(t => 1 + t)]).toEqual([0, 1.5, 2.5]);
            expect(s1a.bassLine!.map(n => n.midi)).toEqual([36]);
            expect(s2b.bassLine!.map(n => n.midi)).toEqual([43, 38]);
        });

        it('bossa 4/4: whole bar matches 2+2 split with clipped durations', () => {
            const whole = buildPianoSegment('band_bossa', {
                chord: C, previous: [], duration: 4, beats: 4, barBeats: 4, barBeatOffset: 0, timeSignature: [4, 4], pulsesPerBeat: 2,
            });
            expect(bassOffsets(whole)).toEqual([0, 1.5, 2, 3.5]);
            expect(pianoOffsets(whole)).toEqual([0, 1.5, 2.5, 3]);

            const first = buildPianoSegment('band_bossa', {
                chord: C, previous: [], duration: 2, beats: 2, barBeats: 4, barBeatOffset: 0, timeSignature: [4, 4], pulsesPerBeat: 2,
            });
            const second = buildPianoSegment('band_bossa', {
                chord: G, previous: first.voicing, duration: 2, beats: 2, barBeats: 4, barBeatOffset: 2, timeSignature: [4, 4], pulsesPerBeat: 2,
            });
            expect([...bassOffsets(first), ...bassOffsets(second).map(t => 2 + t)]).toEqual([0, 1.5, 2, 3.5]);
            expect([...pianoOffsets(first), ...pianoOffsets(second).map(t => 2 + t)]).toEqual([0, 1.5, 2.5, 3]);
            expect(Math.max(...first.notes.map(n => n.offset + n.duration))).toBeCloseTo(2, 9);
            // Fifth of G (43 > 41 -> 38).
            expect(second.bassLine!.map(n => n.midi)).toEqual([38, 38]);
        });

        it('supports multi-bar chords without stretching the pattern', () => {
            const zamba2 = buildPianoSegment('band_zamba', {
                chord: C, previous: [], duration: 6, beats: 6, barBeats: 3, barBeatOffset: 0, timeSignature: [3, 4], pulsesPerBeat: 2,
            });
            expect(bassOffsets(zamba2)).toEqual([0, 1, 2, 3, 4, 5]);
            expect(pianoOffsets(zamba2)).toEqual([0, 1.5, 2.5, 3, 4.5, 5.5]);

            const bossa2 = buildPianoSegment('band_bossa', {
                chord: C, previous: [], duration: 8, beats: 8, barBeats: 4, barBeatOffset: 0, timeSignature: [4, 4], pulsesPerBeat: 2,
            });
            expect(bassOffsets(bossa2)).toEqual([0, 1.5, 2, 3.5, 4, 5.5, 6, 7.5]);
            expect(pianoOffsets(bossa2)).toEqual([0, 1.5, 2.5, 3, 4, 5.5, 6.5, 7]);
        });

        it('uses a neutral per-beat pattern for incompatible meters', () => {
            const zambaIn44 = buildPianoSegment('band_zamba', {
                chord: C, previous: [], duration: 4, beats: 4, barBeats: 4, barBeatOffset: 0, timeSignature: [4, 4], pulsesPerBeat: 2,
            });
            expect(bassOffsets(zambaIn44)).toEqual([0, 1, 2, 3]);
            expect(pianoOffsets(zambaIn44)).toEqual([0, 1, 2, 3]);

            const bossaIn34 = buildPianoSegment('band_bossa', {
                chord: C, previous: [], duration: 3, beats: 3, barBeats: 3, barBeatOffset: 0, timeSignature: [3, 4], pulsesPerBeat: 2,
            });
            expect(bassOffsets(bossaIn34)).toEqual([0, 1, 2]);
            expect(pianoOffsets(bossaIn34)).toEqual([0, 1, 2]);
        });

        it('preserves exact default output when DEFAULT_PERFORMANCE is passed', () => {
            const zOmitted = buildPianoSegment('band_zamba', {
                chord: C, previous: [], duration: 3, beats: 3, barBeats: 3, barBeatOffset: 0, timeSignature: [3, 4], pulsesPerBeat: 2,
            });
            const zDefault = buildPianoSegment('band_zamba', {
                chord: C, previous: [], duration: 3, beats: 3, barBeats: 3, barBeatOffset: 0, timeSignature: [3, 4], pulsesPerBeat: 2,
                performance: DEFAULT_PERFORMANCE, barIndex: 4, performanceSeed: 55,
            });
            expect(zDefault).toEqual(zOmitted);

            const bOmitted = buildPianoSegment('band_bossa', {
                chord: C, previous: [], duration: 4, beats: 4, barBeats: 4, barBeatOffset: 0, timeSignature: [4, 4], pulsesPerBeat: 2,
            });
            const bDefault = buildPianoSegment('band_bossa', {
                chord: C, previous: [], duration: 4, beats: 4, barBeats: 4, barBeatOffset: 0, timeSignature: [4, 4], pulsesPerBeat: 2,
                performance: DEFAULT_PERFORMANCE, barIndex: 4, performanceSeed: 55,
            });
            expect(bDefault).toEqual(bOmitted);
        });

        it('is reproducible per seed and barIndex, and varies across bars and seeds', () => {
            const perf = { seed: 101, humanizeMs: 0, density: 'full' as const, articulation: 'normal' as const, variation: 85 };
            const bar0a = buildPianoSegment('band_zamba', {
                chord: C, previous: [], duration: 3, beats: 3, barBeats: 3, barBeatOffset: 0, timeSignature: [3, 4], pulsesPerBeat: 2,
                performance: perf, barIndex: 0, performanceSeed: 101,
            });
            const bar0b = buildPianoSegment('band_zamba', {
                chord: C, previous: [], duration: 3, beats: 3, barBeats: 3, barBeatOffset: 0, timeSignature: [3, 4], pulsesPerBeat: 2,
                performance: perf, barIndex: 0, performanceSeed: 101,
            });
            const bar1 = buildPianoSegment('band_zamba', {
                chord: C, previous: [], duration: 3, beats: 3, barBeats: 3, barBeatOffset: 0, timeSignature: [3, 4], pulsesPerBeat: 2,
                performance: perf, barIndex: 1, performanceSeed: 101,
            });
            const otherSeed = buildPianoSegment('band_zamba', {
                chord: C, previous: [], duration: 3, beats: 3, barBeats: 3, barBeatOffset: 0, timeSignature: [3, 4], pulsesPerBeat: 2,
                performance: perf, barIndex: 0, performanceSeed: 202,
            });

            expect(bar0a).toEqual(bar0b);
            expect(bar1).not.toEqual(bar0a);
            expect(otherSeed).not.toEqual(bar0a);
        });

        it('matches whole bar vs 2+1 (zamba) and 2+2 (bossa) splits under performance variations', () => {
            const perf = { seed: 303, humanizeMs: 12, density: 'full' as const, articulation: 'long' as const, variation: 75 };
            const zWhole = buildPianoSegment('band_zamba', {
                chord: C, previous: [], duration: 3, beats: 3, barBeats: 3, barBeatOffset: 0, timeSignature: [3, 4], pulsesPerBeat: 2,
                performance: perf, barIndex: 2, performanceSeed: 303,
            });
            const z2 = buildPianoSegment('band_zamba', {
                chord: C, previous: [], duration: 2, beats: 2, barBeats: 3, barBeatOffset: 0, timeSignature: [3, 4], pulsesPerBeat: 2,
                performance: perf, barIndex: 2, performanceSeed: 303,
            });
            const z1 = buildPianoSegment('band_zamba', {
                chord: G, previous: z2.voicing, duration: 1, beats: 1, barBeats: 3, barBeatOffset: 2, timeSignature: [3, 4], pulsesPerBeat: 2,
                performance: perf, barIndex: 2, performanceSeed: 303,
            });
            expect([...bassOffsets(z2), ...bassOffsets(z1).map(t => 2 + t)]).toEqual(bassOffsets(zWhole));
            expect([...pianoOffsets(z2), ...pianoOffsets(z1).map(t => 2 + t)]).toEqual(pianoOffsets(zWhole));
            expect(Math.max(...z2.notes.map(n => n.offset + n.duration))).toBeLessThanOrEqual(2 + 1e-9);
            expect(Math.max(...(z2.bassLine ?? []).map(n => n.offset + n.duration))).toBeLessThanOrEqual(2 + 1e-9);

            const bWhole = buildPianoSegment('band_bossa', {
                chord: C, previous: [], duration: 4, beats: 4, barBeats: 4, barBeatOffset: 0, timeSignature: [4, 4], pulsesPerBeat: 2,
                performance: perf, barIndex: 3, performanceSeed: 303,
            });
            const b1 = buildPianoSegment('band_bossa', {
                chord: C, previous: [], duration: 2, beats: 2, barBeats: 4, barBeatOffset: 0, timeSignature: [4, 4], pulsesPerBeat: 2,
                performance: perf, barIndex: 3, performanceSeed: 303,
            });
            const b2 = buildPianoSegment('band_bossa', {
                chord: G, previous: b1.voicing, duration: 2, beats: 2, barBeats: 4, barBeatOffset: 2, timeSignature: [4, 4], pulsesPerBeat: 2,
                performance: perf, barIndex: 3, performanceSeed: 303,
            });
            expect([...bassOffsets(b1), ...bassOffsets(b2).map(t => 2 + t)]).toEqual(bassOffsets(bWhole));
            expect([...pianoOffsets(b1), ...pianoOffsets(b2).map(t => 2 + t)]).toEqual(pianoOffsets(bWhole));
            expect(Math.max(...b1.notes.map(n => n.offset + n.duration))).toBeLessThanOrEqual(2 + 1e-9);
            expect(Math.max(...(b1.bassLine ?? []).map(n => n.offset + n.duration))).toBeLessThanOrEqual(2 + 1e-9);
        });

        it('matches a 2-bar sustained chord with two consecutive single-bar calls', () => {
            const perf = { seed: 404, humanizeMs: 0, density: 'full' as const, articulation: 'short' as const, variation: 90 };
            const twoBars = buildPianoSegment('band_bossa', {
                chord: C, previous: [], duration: 8, beats: 8, barBeats: 4, barBeatOffset: 0, timeSignature: [4, 4], pulsesPerBeat: 2,
                performance: perf, barIndex: 1, performanceSeed: 404,
            });
            const bar1 = buildPianoSegment('band_bossa', {
                chord: C, previous: [], duration: 4, beats: 4, barBeats: 4, barBeatOffset: 0, timeSignature: [4, 4], pulsesPerBeat: 2,
                performance: perf, barIndex: 1, performanceSeed: 404,
            });
            const bar2 = buildPianoSegment('band_bossa', {
                chord: C, previous: bar1.voicing, duration: 4, beats: 4, barBeats: 4, barBeatOffset: 0, timeSignature: [4, 4], pulsesPerBeat: 2,
                performance: perf, barIndex: 2, performanceSeed: 404,
            });
            expect([...bassOffsets(bar1), ...bassOffsets(bar2).map(t => 4 + t)]).toEqual(bassOffsets(twoBars));
            expect([...pianoOffsets(bar1), ...pianoOffsets(bar2).map(t => 4 + t)]).toEqual(pianoOffsets(twoBars));
        });

        it('does not alter non-band styles (piano, piano_arpeggio) when performance is passed', () => {
            const perf = { seed: 505, humanizeMs: 15, density: 'light' as const, articulation: 'short' as const, variation: 100 };
            for (const style of ['piano', 'piano_arpeggio'] as const) {
                const without = buildPianoSegment(style, { chord: C, previous: [], duration: 1, beats: 2, pulsesPerBeat: 2 });
                const withPerf = buildPianoSegment(style, {
                    chord: C, previous: [], duration: 1, beats: 2, pulsesPerBeat: 2,
                    performance: perf, barIndex: 3, performanceSeed: 505,
                });
                expect(withPerf).toEqual(without);
            }
        });
    });

    describe('voicing and inversion bass', () => {
        const cFirstInv = {
            root: 'C',
            inversion: 1,
            degreeIndex: 0,
            sevenths: false,
            rootKey: 'C',
            mode: 'major' as const,
            octave: 4,
            leading: false,
        };

        it('respects exact notes without reordering when leading is false (piano and piano_arpeggio)', () => {
            const unsorted = ['E4', 'C5', 'G4'];
            const p = buildPianoSegment('piano', {
                chord: unsorted,
                previous: [53, 57, 60],
                duration: 1,
                beats: 2,
                pulsesPerBeat: 2,
                voicing: { ...cFirstInv, leading: false },
            });
            expect(p.voicing).toEqual([64, 72, 67]); // exact E4, C5, G4 order
            expect(p.notes[0].midi).toBe(40); // E2 inversion bass

            const arp = buildPianoSegment('piano_arpeggio', {
                chord: unsorted,
                previous: [53, 57, 60],
                duration: 1,
                beats: 2,
                pulsesPerBeat: 2,
                voicing: { ...cFirstInv, leading: false },
            });
            expect(arp.notes.map(n => n.midi)).toEqual([40, 64, 72, 67]);
        });

        it('keeps the selected inversion bass while voice-leading upper voices when leading is true', () => {
            const res = buildPianoSegment('piano', {
                chord: ['E4', 'G4', 'C5'],
                previous: [60, 64, 67],
                duration: 1,
                beats: 2,
                pulsesPerBeat: 2,
                voicing: { ...cFirstInv, leading: true },
            });
            expect(res.notes[0].midi).toBe(40); // E2 inversion bass kept
            expect(res.voicing).toEqual([60, 64, 67]); // voice-led common tones kept
        });

        it('band styles play inversion bass on beat 1 and the chord real fifth (not bass fifth) when inverted', () => {
            const zamba = buildPianoSegment('band_zamba', {
                chord: ['E4', 'G4', 'C5'], // C/E
                previous: [],
                duration: 3,
                beats: 3,
                barBeats: 3,
                barBeatOffset: 0,
                timeSignature: [3, 4],
                pulsesPerBeat: 2,
                voicing: { ...cFirstInv, leading: false },
            });
            expect(zamba.bassLine!.map(n => n.midi)).toEqual([40, 40, 43]); // E2, E2, G2 (NOT B2=47)
            expect(zamba.voicing).toEqual([64, 67, 72]);

            const bossa = buildPianoSegment('band_bossa', {
                chord: ['E4', 'G4', 'C5'], // C/E
                previous: [],
                duration: 4,
                beats: 4,
                barBeats: 4,
                barBeatOffset: 0,
                timeSignature: [4, 4],
                pulsesPerBeat: 2,
                voicing: { ...cFirstInv, leading: false },
            });
            expect(bossa.bassLine!.map(n => n.midi)).toEqual([40, 40, 43, 43]); // E2, E2, G2, G2
        });

        it('keeps all 7 attacks and inversion bass across a 7/8 bar (split 2+2+3 and full bar)', () => {
            for (const style of ['band_zamba', 'band_bossa'] as const) {
                const whole = buildPianoSegment(style, {
                    chord: ['E4', 'G4', 'C5'],
                    previous: [],
                    duration: 3.5,
                    beats: 7,
                    barBeats: 7,
                    barBeatOffset: 0,
                    timeSignature: [7, 8],
                    pulsesPerBeat: 2,
                    voicing: { ...cFirstInv, leading: false },
                });
                expect(whole.bassLine!.map(n => n.midi)).toEqual([40, 40, 40, 40, 40, 40, 40]);
                expect(Array.from(new Set(whole.notes.map(n => n.offset))).length).toBe(7);

                const s1 = buildPianoSegment(style, {
                    chord: ['E4', 'G4', 'C5'],
                    previous: [],
                    duration: 1.0,
                    beats: 2,
                    barBeats: 7,
                    barBeatOffset: 0,
                    timeSignature: [7, 8],
                    pulsesPerBeat: 2,
                    voicing: { ...cFirstInv, leading: true },
                });
                const s2 = buildPianoSegment(style, {
                    chord: ['B3', 'D4', 'G4'],
                    previous: s1.voicing,
                    duration: 1.0,
                    beats: 2,
                    barBeats: 7,
                    barBeatOffset: 2,
                    timeSignature: [7, 8],
                    pulsesPerBeat: 2,
                    voicing: { ...cFirstInv, root: 'G', degreeIndex: 4, leading: true },
                });
                const s3 = buildPianoSegment(style, {
                    chord: ['A3', 'C4', 'F4'],
                    previous: s2.voicing,
                    duration: 1.5,
                    beats: 3,
                    barBeats: 7,
                    barBeatOffset: 4,
                    timeSignature: [7, 8],
                    pulsesPerBeat: 2,
                    voicing: { ...cFirstInv, root: 'F', degreeIndex: 3, leading: false },
                });
                expect([...s1.bassLine!, ...s2.bassLine!, ...s3.bassLine!].map(n => n.midi)).toEqual([
                    40, 40, 47, 47, 45, 45, 45,
                ]);
                expect(s3.voicing).toEqual([57, 60, 65]);
            }
        });

        it('keeps extensions above the voice-led core in piano, band_bossa and piano_arpeggio', () => {
            const dm13 = ['F4', 'A4', 'C5', 'D5', 'E5', 'G5', 'B5'];
            const dm13Voicing = {
                root: 'D',
                inversion: 1,
                degreeIndex: 1,
                sevenths: true,
                rootKey: 'C',
                mode: 'major' as const,
                octave: 4,
                leading: true,
            };

            for (const style of ['piano', 'band_bossa', 'piano_arpeggio'] as const) {
                const res = buildPianoSegment(style, {
                    chord: dm13,
                    previous: [60, 64, 67],
                    duration: 2.0,
                    beats: 4,
                    barBeats: 4,
                    timeSignature: [4, 4],
                    pulsesPerBeat: 2,
                    voicing: dm13Voicing,
                });
                expect(res.voicing).toEqual([60, 62, 65, 69, 76, 79, 83]);
                if (style === 'band_bossa') {
                    expect(res.bassLine!.map(n => n.midi)).toEqual([41, 41, 45, 45]);
                } else {
                    expect(res.notes[0].midi).toBe(41);
                }
            }
        });
    });
});
