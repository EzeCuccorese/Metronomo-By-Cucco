import { test, expect, openApp } from './fixtures';
import type { Browser, Page } from '@playwright/test';

const VIEWPORTS = [320, 390, 1440] as const;

async function openSevenEightPattern(page: Page) {
    await openApp(page, { newUser: true });
    await page.getByRole('button', { name: 'Biblioteca de Ritmos' }).click();
    const library = page.getByRole('dialog', { name: 'Biblioteca de estilos' });
    await library.getByTestId('genre-search').fill('7/8');
    await page.getByTestId('genre-card-seven_223').click();
    await page.getByRole('tab', { name: 'Ritmos' }).click();
}

async function readLayout(page: Page) {
    return page.evaluate(() => {
        const editor = document.querySelector('[aria-label="Editor de patrón"]')!;
        const toolbar = editor.children[0] as HTMLElement;
        const rect = (node: Element) => {
            const box = node.getBoundingClientRect();
            return { left: box.left, right: box.right, width: box.width };
        };
        const controls = [...editor.querySelectorAll<HTMLElement>('[role="combobox"]')];
        const scrollAncestors: { className: string; scrollWidth: number; clientWidth: number; scrollLeft: number; overflowX: string }[] = [];
        for (let node: Element | null = toolbar; node; node = node.parentElement) {
            const style = getComputedStyle(node);
            if (style.overflowX !== 'visible') {
                scrollAncestors.push({ className: String(node.className), scrollWidth: node.scrollWidth, clientWidth: node.clientWidth, scrollLeft: (node as HTMLElement).scrollLeft, overflowX: style.overflowX });
            }
        }
        const gridScroller = editor.querySelector('[data-testid="pattern-grid"]')!.parentElement!;
        return {
            viewport: innerWidth,
            documentWidth: document.documentElement.scrollWidth,
            editor: rect(editor),
            toolbar: rect(toolbar),
            controls: controls.map(rect),
            gridScroller: { ...rect(gridScroller), scrollWidth: gridScroller.scrollWidth, clientWidth: gridScroller.clientWidth, overflowX: getComputedStyle(gridScroller).overflowX },
            scrollAncestors,
        };
    });
}

async function expectLayoutInsideViewport(page: Page, width: number) {
    const layout = await readLayout(page);
    expect(layout.documentWidth).toBe(width);
    expect(layout.editor.left).toBeGreaterThanOrEqual(0);
    expect(layout.editor.right).toBeLessThanOrEqual(width);
    expect(layout.toolbar.left).toBeGreaterThanOrEqual(0);
    expect(layout.toolbar.right).toBeLessThanOrEqual(width);
    for (const control of layout.controls) {
        expect(control.left).toBeGreaterThanOrEqual(0);
        expect(control.right).toBeLessThanOrEqual(width);
    }
    console.log(`7/14 viewport ${width}: ${JSON.stringify(layout)}`);
}

async function selectGrouping(page: Page, width: number, label: string) {
    const grouping = page.getByTestId('meter-grouping');
    if (width < 500) await grouping.tap();
    else await grouping.click();
    await page.getByRole('option', { name: label, exact: true }).click();
}

async function runViewport(browser: Browser, width: number) {
    const context = await browser.newContext({
        viewport: { width, height: width < 500 ? 844 : 900 },
        hasTouch: width < 500,
        isMobile: width < 500,
    });
    try {
        const page = await context.newPage();
        await openSevenEightPattern(page);
        const grouping = page.getByTestId('meter-grouping');
        await expect(grouping).toContainText('2+2+3');
        const initialLayout = await readLayout(page);
        expect(initialLayout.documentWidth).toBe(width);
        expect(initialLayout.editor.left).toBeGreaterThanOrEqual(0);
        expect(initialLayout.editor.right).toBeLessThanOrEqual(width);
        expect(initialLayout.toolbar.left).toBeGreaterThanOrEqual(0);
        expect(initialLayout.toolbar.right).toBeLessThanOrEqual(width);
        console.log(`7/8 before 7/14 viewport ${width}: ${JSON.stringify(initialLayout)}`);

        await page.getByRole('combobox', { name: 'Subdivisión' }).click();
        await page.getByRole('option', { name: 'Semicorcheas', exact: true }).click();
        await selectGrouping(page, width, '3+2+2');
        await expect(page.getByTestId('pattern-grid')).toHaveAttribute('aria-label', 'Grilla de 14 pasos en 7/8');
        await expect(grouping).toContainText('3+2+2');
        await expect(page.locator('[data-testid^="cell-kick-"]')).toHaveCount(14);
        await expect(page.locator('[data-testid^="cell-hihat-"]')).toHaveCount(14);
        await expectLayoutInsideViewport(page, width);

        await selectGrouping(page, width, 'Sin agrupar');
        await expect(grouping).toContainText('Sin agrupar');
        await expect(page.getByTestId('pattern-grid')).toHaveAttribute('aria-label', 'Grilla de 14 pasos en 7/8');
        await page.reload();
        await page.getByRole('tab', { name: 'Ritmos' }).click();
        await expect(page.getByTestId('meter-grouping')).toContainText('Sin agrupar');
        await expect(page.getByTestId('pattern-grid')).toHaveAttribute('aria-label', 'Grilla de 14 pasos en 7/8');

        const screenshot = `/tmp/cc7-editor-fixed-${width}.png`;
        await page.screenshot({ path: screenshot, fullPage: true, animations: 'disabled' });
        console.log(`captured ${screenshot}`);
    } finally {
        await context.close();
    }
}

test('the irregular editor controls stay inside independent viewports at 7/14', async ({ browser }) => {
    expect(VIEWPORTS).toEqual([320, 390, 1440]);
    for (const width of VIEWPORTS) await runViewport(browser, width);
});
