import { chromium } from 'playwright-core';
import fs from 'fs'; import path from 'path';
const MODELDIR = path.resolve('models/robg/speako-phoneme-recognizer');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: [
  '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=/tmp/jfk48.wav', '--autoplay-policy=no-user-gesture-required', '--no-sandbox', '--disable-dev-shm-usage'] });
const ctx = await browser.newContext({ permissions: ['microphone'] });
const page = await ctx.newPage(); page.on('crash', () => console.log('PAGE CRASHED')); browser.on('disconnected', () => console.log('BROWSER GONE'));
page.on('console', (m) => console.log('console:', m.type(), m.text().slice(0, 200)));
page.on('pageerror', (e) => console.log('pageerror:', e.message));
await page.goto('http://localhost:8765/');
await page.waitForFunction(() => !document.getElementById('rec').disabled, null, { timeout: 240000 });
console.log('STATUS1', await page.textContent('#status'));
await page.click('#rec'); await page.waitForTimeout(6000); await page.click('#rec');
await page.waitForFunction(() => document.getElementById('score').textContent !== '', null, { timeout: 120000 }).catch(() => {});
console.log('STATUS2', await page.textContent('#status'));
console.log('SCORE', await page.textContent('#score'));
console.log('DIAG', await page.textContent('#diag'));
await page.screenshot({ path: '/tmp/app.png', fullPage: true });
await browser.close();
