// Spike: SPIKE_BROWSER=lightpanda swaps chromium.launch() for a Lightpanda process driven over CDP.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { appendFileSync, openSync } from 'node:fs';
import { chromium } from 'playwright';

const launch = chromium.launch.bind(chromium);
const freePort = () => new Promise<number>((resolve) => {
  const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => resolve(port)); });
});

chromium.launch = async (options = {}) => {
  if (process.env.SPIKE_BROWSER !== 'lightpanda')
    return launch({ ...options, executablePath: '/opt/pw-browsers/chromium_headless_shell' });
  const port = await freePort();
  const log = openSync(`${process.env.SPIKE_OUT}/lightpanda-${port}.log`, 'a');
  const args = ['serve', '--port', String(port), '--timezone', 'UTC', '--cdp-allow-timezone-override',
    '--cdp-max-message-size', '67108864',
    ...['stylesheet', 'image', 'iframe', 'media', 'worker', 'beacon'].flatMap((r) => ['--load-resources', r]),
    '--experimental-features', 'animation', ...(process.env.SPIKE_ARGS?.split(' ') ?? [])];
  const child = spawn(process.env.LIGHTPANDA!, args, { stdio: ['ignore', log, log], env: { ...process.env, LIGHTPANDA_DISABLE_TELEMETRY: 'true' } });
  child.on('exit', (code, signal) => appendFileSync(`${process.env.SPIKE_OUT}/exits.log`, `${port} code=${code} signal=${signal}\n`));
  for (let i = 0; ; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break; } catch {}
    if (i > 200) throw new Error('Lightpanda did not start');
    await new Promise((r) => setTimeout(r, 25));
  }
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const close = browser.close.bind(browser);
  browser.close = async (o) => { await close(o).catch(() => {}); child.kill('SIGKILL'); };
  return browser;
};
