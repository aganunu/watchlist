// TV layout/focus fixture for the packaged beta28-tv-layout.js asset.
// It replaces the legacy Python playwright fixture, uses the pinned
// playwright-core dependency and works with an installed Chrome/Chromium/Edge.
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright-core');

const HTML = fs.readFileSync(path.join(__dirname, 'fixtures/tv-layout.html'), 'utf8');
const PATCH = fs.readFileSync(path.join(__dirname, '../app/src/main/assets/beta28-tv-layout.js'), 'utf8');
const VIEWPORTS = [[960, 480], [1280, 720], [1920, 1080], [640, 360]];

function executable() {
    const candidates = [
        process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    ].filter(Boolean);
    const found = candidates.find(candidate => fs.existsSync(candidate));
    if (!found) throw new Error('Chrome/Chromium/Edge executable not found; set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH.');
    return found;
}

let count = 0;
function check(name, condition) {
    if (!condition) throw new Error(name);
    count += 1;
    console.log('PASS ' + name);
}

async function main() {
    const browser = await chromium.launch({headless: true, executablePath: executable()});
    try {
        for (const [width, height] of VIEWPORTS) {
            const page = await browser.newPage({viewport: {width, height}});
            const label = `${width}x${height}`;
            await page.setContent(HTML);

            check(`${label}: installs`, await page.evaluate(PATCH) === 'installed');
            check(`${label}: idempotent`, await page.evaluate(PATCH) === 'already installed');

            await page.evaluate("focusTvElement(document.querySelector('#row15left'))");
            const scrollY = await page.evaluate('scrollY');
            check(`${label}: deep scroll`, scrollY > 500);

            await page.keyboard.press('ArrowLeft');
            check(`${label}: Left enters rail`, await page.evaluate('document.activeElement.closest(".desktop-side [data-view]")?.dataset.view') === 'home');
            check(`${label}: rail entry keeps scroll`, await page.evaluate('scrollY') === scrollY);
            check(`${label}: rail and header visible`, await page.evaluate(`(()=>{
                const rail=document.querySelector('.desktop-side').getBoundingClientRect();
                const top=document.querySelector('.top').getBoundingClientRect();
                return rail.top===0 && rail.bottom===innerHeight && top.top===0 && top.left>=rail.right-1;
            })()`));

            await page.keyboard.press('ArrowRight');
            check(`${label}: Right restores content`, await page.evaluate('document.activeElement.id') === 'row15left');
            check(`${label}: scroll not reset`, await page.evaluate('scrollY') >= scrollY - 100);

            await page.evaluate("focusTvElement(document.querySelector('#row15right'))");
            await page.keyboard.press('ArrowLeft');
            check(`${label}: Left retains row peer`, await page.evaluate('document.activeElement.id') === 'row15left');
            await page.keyboard.press('ArrowLeft');
            await page.keyboard.press('ArrowDown');
            check(`${label}: rail list accessible`, await page.evaluate('document.activeElement.closest(".desktop-side [data-view]")?.dataset.view') === 'list');
            await page.keyboard.press('ArrowDown');
            check(`${label}: rail Add accessible`, await page.evaluate('document.activeElement.id') === 'deskAdd');
            await page.keyboard.press('ArrowUp');
            await page.keyboard.press('Enter');
            check(`${label}: click listener navigates`, await page.evaluate('currentView') === 'list');
            await page.keyboard.press('ArrowRight');
            check(`${label}: no stale home focus`, await page.evaluate('document.activeElement.id') === 'listFirst');

            await page.evaluate("changeView('home');focusTvElement(document.querySelector('#carouselSecond'))");
            await page.keyboard.press('ArrowLeft');
            check(`${label}: carousel previous card`, await page.evaluate('document.activeElement.id') === 'carouselFirst');
            await page.keyboard.press('ArrowLeft');
            check(`${label}: carousel edge enters rail`, await page.evaluate('document.activeElement.closest(".desktop-side [data-view]")?.dataset.view') === 'home');
            await page.keyboard.press('ArrowUp');
            check(`${label}: rail to header`, await page.evaluate('document.activeElement.id') === 'searchTop');
            await page.keyboard.press('ArrowUp');
            check(`${label}: header delegates`, await page.evaluate('delegated') > 0);

            await page.evaluate("focusTvElement(document.querySelector('#row10left'))");
            check(`${label}: Back gives menu shortcut`, await page.evaluate('window.__watchlist27Back()') === true
                && await page.evaluate('document.activeElement.closest(".desktop-side [data-view]")?.dataset.view') === 'home');

            await page.evaluate("modalBg.classList.remove('hidden');focusTvElement(document.querySelector('#field5'))");
            await page.keyboard.press('ArrowDown');
            check(`${label}: modal isolated`, await page.evaluate('modal.contains(document.activeElement)'));
            check(`${label}: modal fits viewport`, await page.evaluate('modal.getBoundingClientRect().height<=innerHeight-23'));
            check(`${label}: modal scroll controls not sticky`, await page.evaluate("getComputedStyle(document.querySelector('.tvx-scroll-tools')).position") === 'static');
            check(`${label}: Back closes modal first`, await page.evaluate('window.__watchlist27Back()') === true
                && !(await page.evaluate('tvfixModalOpen()')));

            await page.evaluate("changeView('player');focusTvElement(document.querySelector('#playerFirst'))");
            check(`${label}: player rail/header hidden`, await page.evaluate(
                "getComputedStyle(document.querySelector('.desktop-side')).display==='none'&&getComputedStyle(document.querySelector('.top')).display==='none'"));
            const before = await page.evaluate('delegated');
            await page.keyboard.press('ArrowLeft');
            check(`${label}: player keys unchanged`, await page.evaluate('delegated') === before + 1);

            await page.close();
        }

        const page = await browser.newPage();
        await page.setContent(HTML);
        await page.evaluate("document.documentElement.dataset.watchlistNativeTv='false'");
        check('non-TV bypass', await page.evaluate(PATCH) === 'installed'
            && !(await page.evaluate("document.documentElement.classList.contains('wl28-tv')")));
        await page.close();
    } finally {
        await browser.close();
    }
    console.log(`RESULT: ${count} checks passed`);
}

main().catch(error => {
    console.error('FAIL ' + error.message);
    process.exit(1);
});
