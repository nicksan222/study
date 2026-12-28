import '../../spike-browser.ts';
import { chromium } from 'playwright';
const html = `<!doctype html><style>
#a{padding:20px;margin:10px;border:5px solid red;width:100px;height:50px;background:rgb(1,2,3)}
#z{zoom:1.25} .grid{display:grid;grid-template-columns:200px 1fr;width:600px} @container (min-width:1px){#c{color:rgb(9,9,9)}}
#scroll{height:100px;overflow:auto;width:200px} #tall{height:2000px} #cover{position:fixed;left:0;top:0;width:50px;height:50px;z-index:9}
:root{--x:7px} #v{margin-left:calc(var(--x)*2)}</style>
<div id=a>box</div><div id=z>z</div><div class=grid><div id=g1>1</div><div id=g2>2</div></div>
<div id=scroll><div id=tall>t</div></div><div id=v>v</div>
<div id=d draggable=true>drag</div><div id=t>drop</div><input id=f type=file><a id=dl href="data:text/plain,hi" download=x.txt>dl</a><canvas id=cv width=10 height=10></canvas>`;
const server = Bun.serve({ port: 0, fetch: () => new Response(html, { headers: { 'content-type': 'text/html' } }) });
const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1000, height: 800 }, acceptDownloads: true })).newPage();
await page.goto(`http://localhost:${server.port}/`);
const t = async (n: string, f: () => Promise<unknown>) => { let r; try { r = await Promise.race([f(), new Promise((_, j) => setTimeout(() => j(new Error('timeout')), 6000))]); } catch (e) { r = 'ERR ' + String((e as Error).message).split('\n')[0].slice(0, 110); } console.log(n.padEnd(24), JSON.stringify(r)); };
const css = (s: string, p: string) => page.evaluate(([s, p]) => getComputedStyle(document.querySelector(s)!).getPropertyValue(p), [s, p]);
await t('box padding+border', async () => { const r = await page.locator('#a').boundingBox(); return [r!.width, r!.height]; });
await t('css zoom', () => css('#z', 'zoom'));
await t('css padding', () => css('#a', 'padding-left'));
await t('css calc(var)', () => css('#v', 'margin-left'));
await t('grid columns w', () => page.evaluate(() => ['g1', 'g2'].map((i) => document.getElementById(i)!.getBoundingClientRect().width)));
await t('scroll', () => page.evaluate(() => { const s = document.getElementById('scroll')!; s.scrollTop = 300; return [s.scrollTop, s.scrollHeight, s.clientHeight]; }));
await t('mouse drag -> dragstart', async () => { await page.evaluate(() => { (window as any).ds = 0; document.addEventListener('dragstart', () => (window as any).ds++); }); await page.locator('#d').dragTo(page.locator('#t')); return page.evaluate(() => (window as any).ds); });
await t('setInputFiles', async () => { await page.locator('#f').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') }); return page.evaluate(async () => (document.getElementById('f') as HTMLInputElement).files![0].text()); });
await t('download', async () => { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 4000 }), page.locator('#dl').click()]); return d.suggestedFilename(); });
await t('canvas pixels', () => page.evaluate(() => { const c = (document.getElementById('cv') as HTMLCanvasElement).getContext('2d')!; c.fillStyle = 'rgb(10,20,30)'; c.fillRect(0, 0, 10, 10); return [...c.getImageData(1, 1, 1, 1).data]; }));
await t('image decode', () => page.evaluate(async () => { const i = new Image(); i.src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='; await i.decode(); return i.naturalWidth; }));
await t('APIs', () => page.evaluate(() => Object.fromEntries(Object.entries({ opfs: typeof navigator.storage?.getDirectory, sw: typeof navigator.serviceWorker, locks: typeof navigator.locks, idb: typeof indexedDB, ResizeObserver: typeof ResizeObserver, IntersectionObserver: typeof IntersectionObserver, MediaRecorder: typeof MediaRecorder, AudioContext: typeof (globalThis as any).AudioContext, getUserMedia: typeof navigator.mediaDevices?.getUserMedia, showPopover: typeof HTMLElement.prototype.showPopover, viewTransition: typeof (document as any).startViewTransition, clipboard: typeof navigator.clipboard?.writeText, OffscreenCanvas: typeof OffscreenCanvas, highlights: typeof (CSS as any).highlights }).filter(([, v]) => v === 'undefined'))));
await t('emulate light', async () => { await page.emulateMedia({ colorScheme: 'light' }); return page.evaluate(() => matchMedia('(prefers-color-scheme: light)').matches); });
await t('viewport resize', async () => { await page.setViewportSize({ width: 390, height: 700 }); return page.evaluate(() => [innerWidth, matchMedia('(max-width: 400px)').matches]); });
await t('touch emulation', async () => { const c = await page.context().newCDPSession(page); await c.send('Emulation.setTouchEmulationEnabled', { enabled: true }); return page.evaluate(() => [navigator.maxTouchPoints, matchMedia('(pointer: coarse)').matches]); });
await t('page.clock', async () => { await page.clock.install({ time: 0 }); await page.clock.fastForward(5000); return page.evaluate(() => Date.now() >= 5000 && Date.now() < 60000); });
await t('pdf worker wasm', () => page.evaluate(() => typeof WebAssembly.instantiate));
await t('offline', async () => { await page.context().setOffline(true); return page.evaluate(() => navigator.onLine); });
await b.close(); server.stop(true); process.exit(0);
