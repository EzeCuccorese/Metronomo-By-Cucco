import { test, expect, openApp, openTab } from './fixtures';

test.describe('harmony voicing UI', () => {
    test.beforeEach(async ({ page }) => {
        await openApp(page);
        await openTab(page, 'Armonía');
        await expect(page.getByRole('switch', { name: 'Séptimas' })).toBeVisible();
    });

    test('creates Dm7/F, switches inversion, keeps duration and id across reload, without audio', async ({ page }) => {
        await page.getByRole('switch', { name: 'Séptimas' }).click();
        await page.getByRole('combobox', { name: 'Inversión', exact: true }).click();
        await page.getByRole('listbox').getByRole('option', { name: '1ª inv.', exact: true }).click();

        await page.getByRole('button', { name: /ii7/i }).first().click();
        const step = page.getByTestId('harmony-step').first();
        await expect(step.getByTestId('harmony-symbol')).toHaveText('Dm7/F');

        const duration = step.getByRole('combobox', { name: 'Duración de ii7' });
        await duration.click();
        await page.getByRole('listbox').getByRole('option', { name: '2 Compases', exact: true }).click();
        await expect(duration).toHaveText('2 Compases');

        // Duration text must not be clipped with ellipsis or overflow horizontally.
        const durationClipped = await duration.evaluate(el => el.scrollWidth > el.clientWidth + 1);
        expect(durationClipped).toBe(false);

        const initialId = await page.evaluate(() => {
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key?.endsWith('harmony.sequence')) {
                    const parsed = JSON.parse(localStorage.getItem(key) ?? '[]');
                    return parsed[0]?.id as string | undefined;
                }
            }
            return undefined;
        });
        expect(initialId).toBeTruthy();

        const stepInv = step.getByRole('combobox', { name: 'Inversión de ii7' });
        await stepInv.click();
        await page.getByRole('listbox').getByRole('option', { name: '2ª inv.', exact: true }).click();
        await expect(step.getByTestId('harmony-symbol')).toHaveText('Dm7/A');
        await expect(duration).toHaveText('2 Compases');

        await stepInv.click();
        await page.getByRole('listbox').getByRole('option', { name: '1ª inv.', exact: true }).click();
        await expect(step.getByTestId('harmony-symbol')).toHaveText('Dm7/F');

        await page.reload();
        await openTab(page, 'Armonía');
        const reloadedStep = page.getByTestId('harmony-step').first();
        await expect(reloadedStep.getByTestId('harmony-symbol')).toHaveText('Dm7/F');
        await expect(reloadedStep.getByRole('combobox', { name: 'Inversión de ii7' })).toHaveText('1ª inv.');
        await expect(reloadedStep.getByRole('combobox', { name: 'Duración de ii7' })).toHaveText('2 Compases');

        const reloadedId = await page.evaluate(() => {
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key?.endsWith('harmony.sequence')) {
                    const parsed = JSON.parse(localStorage.getItem(key) ?? '[]');
                    return parsed[0]?.id as string | undefined;
                }
            }
            return undefined;
        });
        expect(reloadedId).toBe(initialId);
    });

    test('has no horizontal overflow and keeps 44px touch targets on coarse pointers', async ({ page }) => {
        await page.getByRole('switch', { name: 'Séptimas' }).click();
        await page.getByRole('combobox', { name: 'Inversión', exact: true }).click();
        await page.getByRole('listbox').getByRole('option', { name: '1ª inv.', exact: true }).click();
        await page.getByRole('button', { name: /ii7/i }).first().click();

        const step = page.getByTestId('harmony-step').first();
        const duration = step.getByRole('combobox', { name: 'Duración de ii7' });
        await duration.click();
        await page.getByRole('listbox').getByRole('option', { name: '4 Compases', exact: true }).click();
        await expect(duration).toHaveText('4 Compases');

        const layout = await page.evaluate(() => ({
            docOverflow: document.documentElement.scrollWidth - window.innerWidth,
            stepOverflow: (() => {
                const el = document.querySelector('[data-testid="harmony-step"]');
                return el ? el.scrollWidth - el.clientWidth : 0;
            })(),
            durationOverflow: (() => {
                const el = document.querySelector('[aria-label="Duración de ii7"]');
                return el ? el.scrollWidth - el.clientWidth : 0;
            })(),
            isCoarse: window.matchMedia('(pointer: coarse)').matches,
        }));
        expect(layout.docOverflow).toBeLessThanOrEqual(0);
        expect(layout.stepOverflow).toBeLessThanOrEqual(0);
        expect(layout.durationOverflow).toBeLessThanOrEqual(1);

        if (layout.isCoarse) {
            const targets = [
                page.getByRole('switch', { name: 'Séptimas' }).locator('xpath=ancestor::label[1]'),
                page.getByRole('switch', { name: 'Conducción de voces' }).locator('xpath=ancestor::label[1]'),
                page.getByRole('combobox', { name: 'Inversión', exact: true }),
                page.getByRole('button', { name: /ii7/i }).first(),
                step.getByRole('combobox', { name: 'Inversión de ii7' }),
                duration,
                step.getByRole('button', { name: 'Quitar ii7' }),
                page.getByRole('button', { name: 'Limpiar Secuencia' }),
            ];
            for (const target of targets) {
                const box = (await target.boundingBox())!;
                expect(box.width).toBeGreaterThanOrEqual(44);
                expect(box.height).toBeGreaterThanOrEqual(44);
            }
        }
    });
});
