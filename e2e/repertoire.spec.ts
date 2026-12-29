import { test, expect, openApp, AUDIBLE } from './fixtures';

test('stand transposes a loop, mutes the piano and changes songs without leaving playback', async ({ page, probe }) => {
    await openApp(page);
    await page.getByText('Sala de práctica', { exact: true }).first().click();
    const room = page.getByTestId('room');
    for (const [name, rhythm] of [['Patio', 'zamba'], ['Mar', 'bossa_nova']]) {
        await room.getByText('Repertorio').click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel('Nombre del tema').fill(name);
        await dialog.getByLabel('Arreglo').selectOption(rhythm);
        await dialog.getByLabel('Cifrado').fill('A | Am Dm E7 Am | 2\nB | C F G7 C | 1');
        await dialog.getByText('Guardar y cargar').click();
        await expect(room.getByRole('heading', { name })).toBeVisible();
    }
    await room.getByText(/Atril/).click();
    const stage = page.getByTestId('stage-mode');
    await stage.getByLabel('Subir semitono').click();
    await stage.getByLabel('Repetir sección').selectOption('1');
    await expect(stage.getByTestId('stage-chord')).toContainText('B · C#');
    await stage.getByTestId('stage-play-toggle').click();
    expect(await probe.listen(0.9)).toBeGreaterThan(AUDIBLE);
    await stage.getByLabel('Silenciar PIANO').click();
    await stage.getByLabel('Tema siguiente').click();
    await expect(stage.getByText('Patio')).toBeVisible();
    await expect(stage.getByLabel('Silenciar PIANO')).toHaveAttribute('aria-pressed', 'true');
    await expect(stage.getByTestId('stage-chord')).toContainText('A · Am');
    await expect(stage.getByRole('button', { name: 'Pausar ensayo' })).toBeVisible();
    await expect(stage.getByRole('button', { name: 'Pausar ensayo' })).toBeEnabled();
    await expect(stage.getByRole('button', { name: 'Detener ensayo' })).toBeVisible();
    await expect(stage.getByRole('button', { name: 'Detener ensayo' })).toBeEnabled();
    expect(await probe.listen(0.9)).toBeGreaterThan(AUDIBLE);
});

test('room keeps playback across panel changes and rejects malformed archives', async ({ page }) => {
    await openApp(page);
    await page.goto('/#sala');
    const room = page.getByTestId('room');
    await room.getByText(/Iniciar/).click();
    await room.getByText('Armonía', { exact: true }).click();
    await expect(page.getByTestId('play-toggle')).toHaveAccessibleName(/Detener/);
    await page.getByText('Sala de práctica', { exact: true }).first().click();
    await room.getByText(/Detener/).click();
    await room.getByText('Respaldo').click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('input[type="file"][accept=".json,application/json"]').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
    await expect(dialog.getByRole('status')).toContainText('inválido');
    await expect(dialog.getByText(/Combinar y mantener/)).toHaveCount(0);
});
