import type { Locator, Page } from '@playwright/test';
import type { AudioProbe } from './fixtures';
import { test, expect, openApp, openTab, setBpm, setMuted, AUDIBLE } from './fixtures';

type StyleStatusWindow = Window & {
    __probe?: { ctx: AudioContext | null };
    __styleStatusHistory?: Record<string, { status: string; at: number }[]>;
    __styleStatusObservers?: MutationObserver[];
};

const observeStatusTransitions = async (page: Page, cardId: string) => {
    await page.getByTestId(`genre-card-${cardId}`).evaluate(card => {
        const key = card.getAttribute('data-testid') ?? '';
        const target = window as StyleStatusWindow;
        const history: { status: string; at: number }[] = [];
        target.__styleStatusHistory = { ...target.__styleStatusHistory, [key]: history };

        const recordStatus = () => {
            const status = card.querySelector('.genre-style-status')?.textContent?.trim();
            if (status && status !== history[history.length - 1]?.status) {
                history.push({ status, at: target.__probe?.ctx?.currentTime ?? 0 });
            }
        };
        const observer = new MutationObserver(recordStatus);
        observer.observe(card, { childList: true, characterData: true, subtree: true });
        target.__styleStatusObservers = [...(target.__styleStatusObservers ?? []), observer];
    });
};

type SelectAtNextBar = {
    page: Page,
    probe: AudioProbe,
    library: Locator,
    barAnchor: number,
    bpm: number,
    cardId: string,
    search: string,
    expectedTempo: number,
    expectedStatus: 'Activo' | 'Restaurar original',
    expectQueue: boolean,
};

const selectAtNextBar = async ({
    page, probe, library, barAnchor, bpm, cardId, search, expectedTempo, expectedStatus, expectQueue,
}: SelectAtNextBar) => {
    await library.getByTestId('genre-search').fill(search);
    const barDuration = 60 / bpm * (4 / 8) * 6;
    const now = await probe.now();
    const nextBar = barAnchor + (Math.floor((now - barAnchor) / barDuration) + 1) * barDuration;
    const clickAt = nextBar + 0.05;
    await page.waitForFunction(target => {
        const ctx = (window as unknown as StyleStatusWindow).__probe?.ctx;
        return Boolean(ctx && ctx.currentTime >= target);
    }, clickAt, { polling: 5, timeout: 5000 });
    const card = page.getByTestId(`genre-card-${cardId}`);
    await observeStatusTransitions(page, cardId);
    await card.click();
    const selectedAt = await probe.now();
    const activationBoundary = barAnchor + (Math.floor((selectedAt - barAnchor) / barDuration) + 1) * barDuration;
    await page.waitForFunction(boundary => {
        const ctx = (window as unknown as StyleStatusWindow).__probe?.ctx;
        return Boolean(ctx && ctx.currentTime >= boundary + 0.12);
    }, activationBoundary, { timeout: Math.max(5000, barDuration * 1000 + 3000) });

    const status = card.locator('.genre-style-status');
    await expect(status).toHaveText(expectedStatus);
    const history = await page.evaluate(key => {
        const target = window as unknown as StyleStatusWindow;
        return target.__styleStatusHistory?.[key] ?? [];
    }, `genre-card-${cardId}`);
    if (expectQueue) {
        const queuedAt = history.find(change => change.status === 'En cola')?.at;
        const activatedAt = history.find(change => change.status === expectedStatus)?.at;
        expect(queuedAt, `${cardId} should be observed as queued before activation`).toBeDefined();
        expect(activatedAt, `${cardId} should be observed as active after being queued`).toBeDefined();
        expect(activatedAt!).toBeGreaterThan(queuedAt!);
        expect(activatedAt!).toBeGreaterThanOrEqual(activationBoundary - 0.2);
    }
    await expect(page.getByTestId('preset-select').locator('input')).toHaveValue(cardId);
    await expect(page.getByTestId('bpm-input')).toHaveValue(String(expectedTempo));
    return activationBoundary;
};

test('switches edited chacarera variants at a bar boundary and preserves its mix and edit', async ({ page, probe }) => {
    await openApp(page);

    // Load the base before playback so editing applies to Chacarera, not the default Rock preset.
    await page.getByRole('button', { name: 'Biblioteca de Ritmos' }).click();
    const library = page.getByRole('dialog', { name: 'Biblioteca de estilos' });
    await library.getByTestId('genre-search').fill('chacarera');
    await library.getByTestId('genre-card-chacarera').click();
    await expect(library).toBeHidden();
    const preset = page.getByTestId('preset-select').locator('input');
    await expect(preset).toHaveValue('chacarera');
    await expect(page.getByTestId('bpm-input')).toHaveValue('138');
    await setBpm(page, 120);

    await openTab(page, 'Ritmos');
    const editedHit = page.getByTestId('cell-bombo_leguero-2');
    await editedHit.click();
    await expect(editedHit).toHaveAttribute('aria-pressed', 'true');

    await openTab(page, 'Mezclador');
    // Palmas are routed through the snare mixer channel.
    await setMuted(page, 'snare', true);
    await setMuted(page, 'click', true);
    const mutedSnare = page.getByTestId('mute-snare');
    const mutedClick = page.getByTestId('mute-click');

    const startBeforeClick = await probe.now();
    await page.getByTestId('play-toggle').click();
    const startAfterClick = await probe.now();
    await expect(page.getByTestId('play-toggle')).toHaveText(/DETENER/);
    expect(await probe.listen(0.9)).toBeGreaterThan(AUDIBLE);
    let barAnchor = (startBeforeClick + startAfterClick) / 2 + 0.05;

    await page.getByRole('button', { name: 'Biblioteca de Ritmos' }).click();
    const playingLibrary = page.getByRole('dialog', { name: 'Biblioteca de estilos' });
    barAnchor = await selectAtNextBar({ page, probe, library: playingLibrary, barAnchor, bpm: 120,
        cardId: 'chacarera_trunca', search: 'chacarera trunca', expectedTempo: 132,
        expectedStatus: 'Activo', expectQueue: true });
    barAnchor = await selectAtNextBar({ page, probe, library: playingLibrary, barAnchor, bpm: 132,
        cardId: 'chacarera', search: 'chacarera', expectedTempo: 138,
        expectedStatus: 'Restaurar original', expectQueue: false });

    // The modal stays open during playback; return to the editor tab after both bar-boundary changes.
    await playingLibrary.getByRole('button', { name: 'Cerrar biblioteca' }).click();
    await openTab(page, 'Ritmos');
    await expect(editedHit).toHaveAttribute('aria-pressed', 'true');
    await openTab(page, 'Mezclador');
    await expect(mutedSnare).toHaveAttribute('aria-pressed', 'true');
    await expect(mutedClick).toHaveAttribute('aria-pressed', 'true');
    expect(await probe.listen(1.5)).toBeGreaterThan(AUDIBLE);

    await setMuted(page, 'click', false);
    await expect(page.getByTestId('play-toggle')).toHaveText(/DETENER/);
    await page.getByRole('button', { name: 'Biblioteca de Ritmos' }).click();
    const enabledClickLibrary = page.getByRole('dialog', { name: 'Biblioteca de estilos' });
    barAnchor = await selectAtNextBar({ page, probe, library: enabledClickLibrary, barAnchor, bpm: 138,
        cardId: 'chacarera_trunca', search: 'chacarera trunca', expectedTempo: 132,
        expectedStatus: 'Activo', expectQueue: true });
    barAnchor = await selectAtNextBar({ page, probe, library: enabledClickLibrary, barAnchor, bpm: 132,
        cardId: 'chacarera', search: 'chacarera', expectedTempo: 138,
        expectedStatus: 'Restaurar original', expectQueue: false });
    await enabledClickLibrary.getByRole('button', { name: 'Cerrar biblioteca' }).click();
    await openTab(page, 'Mezclador');
    await expect(mutedClick).toHaveAttribute('aria-pressed', 'false');
    expect(await probe.listen(1.5)).toBeGreaterThan(AUDIBLE);
    await page.getByTestId('play-toggle').click();
    await expect(page.getByTestId('play-toggle')).toHaveText(/INICIAR/);
});
