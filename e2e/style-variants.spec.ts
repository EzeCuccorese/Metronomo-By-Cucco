import { test, expect, openApp, openTab, setBpm, setMuted, AUDIBLE } from './fixtures';

test('switches edited chacarera variants at a bar boundary and preserves its mix and edit', async ({ page, probe }) => {
    await openApp(page);
    await setBpm(page, 240);

    // Load the base before playback so editing applies to Chacarera, not the default Rock preset.
    await page.getByRole('button', { name: 'Biblioteca de Ritmos' }).click();
    const library = page.getByRole('dialog', { name: 'Biblioteca de estilos' });
    await library.getByTestId('genre-search').fill('chacarera');
    await library.getByTestId('genre-card-chacarera').click();
    await expect(library).toBeHidden();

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

    await page.getByTestId('play-toggle').click();
    await expect(page.getByTestId('play-toggle')).toHaveText(/DETENER/);
    expect(await probe.listen(0.9)).toBeGreaterThan(AUDIBLE);

    const preset = page.getByTestId('preset-select').locator('input');
    await expect(preset).toHaveValue('chacarera');
    await page.getByRole('button', { name: 'Biblioteca de Ritmos' }).click();
    const playingLibrary = page.getByRole('dialog', { name: 'Biblioteca de estilos' });
    await playingLibrary.getByTestId('genre-search').fill('chacarera trunca');
    await playingLibrary.getByTestId('genre-card-chacarera_trunca').click();
    await expect(playingLibrary.getByTestId('genre-card-chacarera_trunca').locator('.genre-style-status'))
        .toHaveText('En cola');

    await expect(preset).toHaveValue('chacarera_trunca');

    await playingLibrary.getByTestId('genre-search').fill('chacarera');
    await playingLibrary.getByTestId('genre-card-chacarera').click();
    await expect(playingLibrary.getByTestId('genre-card-chacarera').locator('.genre-style-status'))
        .toHaveText('En cola');
    await expect(preset).toHaveValue('chacarera');

    // The modal stays open during playback; return to the editor tab after the queued switch.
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
    await enabledClickLibrary.getByTestId('genre-search').fill('chacarera trunca');
    await enabledClickLibrary.getByTestId('genre-card-chacarera_trunca').click();
    await expect(preset).toHaveValue('chacarera_trunca');
    await enabledClickLibrary.getByTestId('genre-search').fill('chacarera');
    await enabledClickLibrary.getByTestId('genre-card-chacarera').click();
    await expect(preset).toHaveValue('chacarera');
    await enabledClickLibrary.getByRole('button', { name: 'Cerrar biblioteca' }).click();
    await openTab(page, 'Mezclador');
    await expect(mutedClick).toHaveAttribute('aria-pressed', 'false');
    expect(await probe.listen(1.5)).toBeGreaterThan(AUDIBLE);
    await page.getByTestId('play-toggle').click();
    await expect(page.getByTestId('play-toggle')).toHaveText(/INICIAR/);
});
