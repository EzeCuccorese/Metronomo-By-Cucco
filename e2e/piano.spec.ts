import type { Page } from '@playwright/test';
import { test, expect, openApp, openTab, play, selectPreset, setBpm, setMuted, AUDIBLE, SILENT } from './fixtures';

/** Hovering the panel downloads the samples; waits until the real piano is decoded. */
async function waitForPianoSamples(page: Page) {
    await openTab(page, 'Armonía y Piano');
    const panel = page.getByTestId('piano-panel');
    await panel.scrollIntoViewIfNeeded();
    await panel.hover();
    await expect(page.getByTestId('piano-status')).toHaveAttribute('data-status', 'ready', { timeout: 15_000 });
}

async function choose(page: Page, combobox: string, option: string) {
    await page.getByRole('combobox', { name: combobox }).click();
    await page.getByRole('option', { name: option, exact: true }).click();
}

test.describe('piano', () => {
    test('the tracker layout plays two rows from the computer keyboard', async ({ page }) => {
        await openApp(page);
        await openTab(page, 'Armonía y Piano');
        await page.getByTestId('piano-panel').scrollIntoViewIfNeeded();
        await page.getByRole('combobox', { name: /Distribución/ }).click();
        await page.getByRole('option', { name: 'Tracker (2 filas)' }).click();
        await page.getByRole('button', { name: 'Teclado PC' }).click();
        await page.locator('body').click({ position: { x: 2, y: 2 } });
        await page.keyboard.down('KeyZ'); // low row: C
        await page.keyboard.down('KeyQ'); // high row: the C an octave up
        await expect(page.getByTestId('piano-key-48')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.getByTestId('piano-key-60')).toHaveAttribute('aria-pressed', 'true');
        await page.keyboard.up('KeyZ');
        await page.keyboard.up('KeyQ');
        await expect(page.getByTestId('piano-key-48')).toHaveAttribute('aria-pressed', 'false');
        await expect(page.getByTestId('piano-key-60')).toHaveAttribute('aria-pressed', 'false');
    });

    test('a MIDI keyboard plays the on-screen keys, and hot-unplug lets go of them', async ({ page }) => {
        await page.addInitScript(() => {
            const input = { id: 'k1', name: 'Test Keys', state: 'connected', type: 'input', onmidimessage: null as null | ((e: unknown) => void) };
            const access = Object.assign(new EventTarget(), { inputs: new Map([['k1', input]]) });
            (window as unknown as Record<string, unknown>).__midi = { input, access };
            (navigator as unknown as Record<string, unknown>).requestMIDIAccess = async () => access;
        });
        await openApp(page);
        await openTab(page, 'Armonía y Piano');
        await page.getByTestId('piano-panel').scrollIntoViewIfNeeded();
        await page.getByTestId('midi-connect').click();
        await expect(page.getByTestId('midi-status')).toContainText('Test Keys');
        await page.evaluate(() => {
            const m = (window as unknown as { __midi: { input: { onmidimessage: (e: unknown) => void } } }).__midi;
            m.input.onmidimessage({ data: new Uint8Array([0x90, 60, 100]), currentTarget: m.input });
        });
        await expect(page.getByTestId('piano-key-60')).toHaveAttribute('aria-pressed', 'true');
        await page.evaluate(() => {
            const m = (window as unknown as { __midi: { input: { state: string }; access: EventTarget } }).__midi;
            m.input.state = 'disconnected';
            const e = new Event('statechange');
            Object.assign(e, { port: m.input });
            m.access.dispatchEvent(e);
        });
        await expect(page.getByTestId('piano-key-60')).toHaveAttribute('aria-pressed', 'false');
    });

    test('pressing a key plays a sampled piano note, and releasing it lets it fade', async ({ page, probe, consoleErrors }) => {
        await openApp(page);
        await waitForPianoSamples(page);

        const key = page.getByTestId('piano-key-60'); // Do 4
        await expect(key).toHaveAccessibleName(/Do 4/);
        const box = (await key.boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.85);
        await page.mouse.down();
        await expect(key).toHaveAttribute('aria-pressed', 'true');
        expect(await probe.listen(0.4)).toBeGreaterThan(AUDIBLE);

        await page.mouse.up();
        await expect(key).toHaveAttribute('aria-pressed', 'false');
        const releasedAt = await probe.now();
        await probe.listen(1.2);
        expect(await probe.peakBetween(releasedAt + 0.9, releasedAt + 1.2)).toBeLessThan(SILENT);
        expect(consoleErrors).toEqual([]);
    });

    test('the computer keyboard plays notes only while the panel has focus (or "Teclado PC" is on)', async ({ page, probe }) => {
        await openApp(page);
        await waitForPianoSamples(page);

        // Focus elsewhere: "A" is not a note.
        await page.getByTestId('bpm-input').focus();
        await page.getByTestId('bpm-input').blur();
        await page.keyboard.down('KeyA');
        expect(await probe.listen(0.3)).toBeLessThan(SILENT);
        await page.keyboard.up('KeyA');

        await page.getByRole('button', { name: 'Teclado PC' }).click();
        await page.keyboard.down('KeyA');
        await expect(page.getByTestId('piano-key-48')).toHaveAttribute('aria-pressed', 'true');
        expect(await probe.listen(0.3)).toBeGreaterThan(AUDIBLE);
        await page.keyboard.up('KeyA');
        await expect(page.getByTestId('piano-key-48')).toHaveAttribute('aria-pressed', 'false');
    });

    test('the "Piano" accompaniment plays the progression on the PIANO mixer channel', async ({ page, probe }) => {
        await openApp(page);
        await selectPreset(page, 'Metronome (4/4)'); // no drums: only the piano is heard
        await openTab(page, 'Armonía y Piano');
        await page.getByText('I', { exact: true }).click();
        await page.getByText('V', { exact: true }).click();
        await choose(page, 'Estilo', 'Piano (bajo + acordes)');
        await waitForPianoSamples(page);
        await setMuted(page, 'click', true);

        await play(page);
        expect(await probe.listen(1.5)).toBeGreaterThan(AUDIBLE);
        // The sounding chord is highlighted on the keyboard.
        await expect(page.locator('.piano-key.is-root').first()).toBeVisible();

        await setMuted(page, 'piano', true);
        await probe.listen(0.4); // let the ringing notes decay through the muted strip
        expect(await probe.listen(1.2)).toBeLessThan(SILENT);
    });

    test('a melody recorded across a tab switch loops in time with the metronome', async ({ page, probe }) => {
        await openApp(page);
        await selectPreset(page, 'Metronome (4/4)');
        await setBpm(page, 240); // 1 s per 4/4 bar
        await waitForPianoSamples(page);
        await choose(page, 'Largo', '1 compás');
        await setMuted(page, 'click', true);

        await page.getByRole('button', { name: 'Grabar' }).click();
        const status = page.getByTestId('melody-status');
        await expect(status).toContainText('Grabando', { timeout: 5_000 });
        // Hit low on the key: full velocity, well above the probe's threshold.
        const keyBox = (await page.getByTestId('piano-key-64').boundingBox())!;
        await page.getByTestId('piano-key-64').dispatchEvent('pointerdown', {
            button: 0, pointerId: 7, pointerType: 'mouse', clientX: keyBox.x + keyBox.width / 2, clientY: keyBox.y + keyBox.height - 2,
        });
        await page.waitForTimeout(150);
        await page.getByTestId('piano-key-64').dispatchEvent('pointerup', { button: 0, pointerId: 7, pointerType: 'mouse' });

        await openTab(page, 'Mezclador');
        await expect(status).toHaveText('1 nota · 1 compás · sonando en loop', { timeout: 5_000 });
        await openTab(page, 'Armonía y Piano');
        await expect(status).toContainText('1 nota · 1 compás', { timeout: 5_000 });
        await expect(page.getByRole('button', { name: 'Loop' })).toHaveAttribute('aria-pressed', 'true');

        // Nobody touches the keys now: what we hear is the loop.
        const t0 = await probe.now();
        await probe.listen(2.2);
        // A piano note fluctuates while it rings: onsets closer than 0.3 s belong to the same note.
        // (a) The loop is audible: presence only, sampled peaks are too coarse for timing.
        expect(await probe.peakBetween(t0, t0 + 2.2)).toBeGreaterThan(AUDIBLE);
        // (b) Exact periodicity comes from the scheduled start times of the sample voices.
        const starts = await probe.startTimes('AudioBufferSourceNode', t0, t0 + 3);
        expect(starts.length).toBeGreaterThanOrEqual(2);
        starts.slice(1).forEach((t, i) => expect(t - starts[i]).toBeCloseTo(1, 3)); // once per 1 s bar
    });
});
