import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openTab, play, stop, setBpm, AUDIBLE, SILENT } from './fixtures';
import { installStereoProbe, StereoProbe } from './stereoProbe';

const LAYOUT_TODO = JSON.stringify({
    preset: 'todo',
    panels: {
        pulse: 'open',
        instruments: 'open',
        sequencer: 'open',
        mixer: 'open',
        practice: 'collapsed',
        harmony: 'open',
        study: 'open',
        piano: 'open',
    },
});

async function openBandMixer(page: Page) {
    await page.addInitScript(installStereoProbe);
    await page.addInitScript(([todo]) => {
        if (sessionStorage.getItem('__bass_mixer_seeded')) return;
        sessionStorage.setItem('__bass_mixer_seeded', '1');
        localStorage.clear();
        const set = (key: string, value: unknown) => localStorage.setItem(`metronomo:v1:${key}`, JSON.stringify(value));
        set('ui.layout.v1', JSON.parse(todo));
        set('tips.seen', ['play', 'piano', 'layout']);
        // Band style matching the default 4/4 bar: plays synthesized bass + piano + percussion together.
        set('harmony.style', 'band_bossa');
        set('harmony.sequence', [{ id: 'i', degree: 'I', notes: ['C4', 'E4', 'G4'], durationUnits: 4 }]);
    }, [LAYOUT_TODO] as const);

    await page.goto('/');
    await expect(page.getByTestId('play-toggle')).toBeVisible();
    await setBpm(page, 120);
    await openTab(page, 'Mezclador');
    await expect(page.getByTestId('mixer-channel-bass')).toBeVisible();
    await expect(page.getByTestId('mixer-channel-piano')).toBeVisible();
}

async function movePan(page: Page, direction: 'left' | 'right', targetValue: number) {
    const pan = page.getByRole('slider', { name: 'Paneo Bajo' });
    await pan.focus();
    await pan.press('Home');
    const key = direction === 'left' ? 'ArrowLeft' : 'ArrowRight';
    for (let i = 0; i < 20; i++) {
        await pan.press(key);
    }
    await expect(pan).toHaveAttribute('aria-valuenow', String(targetValue));
}

test.describe('bass mixer stereo isolation', () => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'Web Audio stereo probe runs in Chromium');

    test('solo isolates bass audibly with no percussion or piano leak, and solo overrides mute until released', async ({ page }) => {
        const probe = new StereoProbe(page);
        await openBandMixer(page);

        const soloBass = page.getByTestId('solo-bass');
        const muteBass = page.getByTestId('mute-bass');
        const pianoStrip = page.getByTestId('mixer-channel-piano');

        await expect(muteBass).toHaveAttribute('aria-pressed', 'false');
        await soloBass.click();
        await expect(soloBass).toHaveAttribute('aria-pressed', 'true');
        await expect(pianoStrip).toHaveClass(/muted/);

        // Hard-left pan lets the right channel prove directly that percussion and piano do not leak.
        await movePan(page, 'left', -1);

        await play(page);
        // 4/4 bar at 120 BPM lasts 2.0 s; 2.3 s covers at least one full bass/piano/percussion bar.
        const soloActive = await probe.listenStereo(2.3);
        expect(soloActive.samples).toBeGreaterThan(20);
        expect(soloActive.leftPeak).toBeGreaterThan(AUDIBLE);
        expect(soloActive.rightPeak).toBeLessThan(SILENT);

        // Toggle mute while Solo stays active: percussion and piano must remain silent on R.
        // Per useMixer.ts, Solo overrides the channel mute until Solo ends, so bass keeps sounding on L.
        await muteBass.click();
        await expect(muteBass).toHaveAttribute('aria-pressed', 'true');
        await expect(soloBass).toHaveAttribute('aria-pressed', 'true');

        await probe.waitAudio(0.35);
        const soloMuted = await probe.listenStereo(2.2);
        expect(soloMuted.samples).toBeGreaterThan(20);
        expect(soloMuted.rightPeak).toBeLessThan(SILENT);
        expect(soloMuted.leftPeak).toBeGreaterThan(AUDIBLE);

        // Release Solo: the rest of the band (percussion + piano) returns in stereo.
        await soloBass.click();
        await expect(soloBass).toHaveAttribute('aria-pressed', 'false');
        await expect(muteBass).toHaveAttribute('aria-pressed', 'true');
        await probe.waitAudio(0.35);
        const bandRestored = await probe.listenStereo(2.2);
        expect(bandRestored.samples).toBeGreaterThan(20);
        expect(bandRestored.leftPeak).toBeGreaterThan(AUDIBLE);
        expect(bandRestored.rightPeak).toBeGreaterThan(AUDIBLE);

        await stop(page);
    });

    test('panning soloed bass moves audio clearly to both left and right channels', async ({ page }) => {
        const probe = new StereoProbe(page);
        await openBandMixer(page);

        const soloBass = page.getByTestId('solo-bass');
        await soloBass.click();
        await expect(soloBass).toHaveAttribute('aria-pressed', 'true');

        await play(page);

        // Pan hard left via real UI keyboard control.
        await movePan(page, 'left', -1);
        await probe.waitAudio(0.25);
        const leftStats = await probe.listenStereo(2.3);
        expect(leftStats.samples).toBeGreaterThan(20);
        expect(leftStats.leftPeak).toBeGreaterThan(AUDIBLE);
        expect(leftStats.leftRms).toBeGreaterThan(leftStats.rightRms * 4);
        expect(leftStats.rightPeak).toBeLessThan(leftStats.leftPeak * 0.25);

        // Pan hard right via real UI keyboard control.
        await movePan(page, 'right', 1);
        await probe.waitAudio(0.25);
        const rightStats = await probe.listenStereo(2.3);
        expect(rightStats.samples).toBeGreaterThan(20);
        expect(rightStats.rightPeak).toBeGreaterThan(AUDIBLE);
        expect(rightStats.rightRms).toBeGreaterThan(rightStats.leftRms * 4);
        expect(rightStats.leftPeak).toBeLessThan(rightStats.rightPeak * 0.25);

        await stop(page);
    });
});
