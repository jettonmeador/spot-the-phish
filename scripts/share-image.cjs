#!/usr/bin/env node
/*
  Makes assets/share.png (1200 x 630), the Open Graph image for the public preview.

    node scripts/share-image.cjs

  Drawn with the brand fonts and the opening screen's illustration. Hex values
  appear only inside the inline SVG artwork, as the brand rules allow.
  The image is for the preview only: it isn't in the SCORM package.
*/
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { start } = require('./serve.cjs');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const art = /<div class="stp-intro__art">\s*(<svg[\s\S]*?<\/svg>)/.exec(html)[1]
  .replace(/ preserveAspectRatio="[^"]*"/, '').replace(/ role="img" aria-labelledby="[^"]*"/, ' aria-hidden="true"').replace(/<title[\s\S]*?<\/title>/, '');

const page = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<link rel="stylesheet" href="/fonts.css"><link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/components.css">
<style>
  html, body { margin: 0; }
  .card { width: 1200px; height: 630px; box-sizing: border-box; display: grid; grid-template-columns: 1fr 420px; background: var(--tl-bg); border-top: 10px solid var(--tl-accent); }
  .text { padding: 72px 64px 56px 80px; display: flex; flex-direction: column; }
  .label { font-family: var(--tl-font-body); font-size: 22px; font-weight: var(--tl-weight-semibold); letter-spacing: var(--tl-tracking-label); text-transform: uppercase; color: var(--tl-action); }
  .rule { width: 72px; height: 5px; background: var(--tl-accent); margin: 22px 0 26px; }
  h1 { margin: 0; font-family: var(--tl-font-heading); font-weight: 400; font-size: 104px; line-height: 1; letter-spacing: var(--tl-tracking-tight); color: var(--tl-text); }
  h1 em { color: var(--tl-action); }
  p { margin: 28px 0 0; font-family: var(--tl-font-body); font-size: 30px; line-height: 1.4; color: var(--tl-text-muted); max-width: 600px; }
  .by { margin-top: auto; display: flex; align-items: center; gap: 14px; font-family: var(--tl-font-body); font-size: 22px; color: var(--tl-text); }
  .by img { width: 40px; height: 40px; }
  .art { overflow: hidden; border-left: 1px solid var(--tl-border); }
  .art svg { display: block; width: 100%; height: 100%; }
</style></head><body>
<div class="card">
  <div class="text">
    <span class="label">Phishing awareness · 10 minutes</span>
    <div class="rule"></div>
    <h1>Spot the <em>Phish</em></h1>
    <p>Learn the 5 tells, then practice on an inbox that looks like the real thing.</p>
    <div class="by"><img src="/assets/logo-mark.svg" alt="">Tideline Learning Studio</div>
  </div>
  <div class="art">${art.replace('<svg ', '<svg preserveAspectRatio="xMidYMid slice" ')}</div>
</div></body></html>`;

(async () => {
  const server = await start(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const tmp = path.join(root, '.share-render.html');
  fs.writeFileSync(tmp, page);
  const browser = await chromium.launch();
  try {
    const pg = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
    await pg.goto(`${base}/.share-render.html`);
    await pg.evaluate(() => document.fonts.ready);
    await pg.screenshot({ path: path.join(root, 'assets', 'share.png') });
    console.log('Wrote assets/share.png (1200 x 630)');
  } finally {
    await browser.close();
    server.close();
    fs.rmSync(tmp, { force: true });
  }
})();
