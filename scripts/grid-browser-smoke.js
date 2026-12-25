// Run this function with an existing Playwright page, like touch-browser-smoke.js.
// It owns fresh contexts only; layout/map changes are setup callbacks, not input tests.
// Checks the grid's actual raster pixels, retained square geometry, and texture disposal.
async (existingPage, options = {}) => {
  const url = new URL(options.url ?? 'http://127.0.0.1:5173/');
  const local = url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  const deployed = url.origin === 'https://dannychenmsft.github.io' && url.pathname === '/tabletop/';
  if ((!local && !deployed) || url.username || url.password || url.search || url.hash) {
    throw new Error('Use a loopback fixture or the deployed tabletop Pages URL');
  }
  const browser = existingPage.context().browser();
  if (!browser) throw new Error('An isolated browser context is required');
  const report = {
    ok: false, browser: browser.version(), url: url.href, cases: [], errors: [],
    limits: ['Software browser check; the reported laptop GPU artifact was not reproduced.',
      'Map/layout selection uses setup callbacks. Physical DPI/driver behavior is not certified.'],
  };
  const configurations = [
    { width: 1366, height: 768, dpr: 1, layout: '2p-laptop', players: 2 },
    { width: 1920, height: 1080, dpr: 1.5, layout: '4p-laptop', players: 4 },
    { width: 390, height: 844, dpr: 2, layout: '2p-phone', players: 2 },
  ];
  for (const config of configurations) {
    const context = await browser.newContext({
      viewport: { width: config.width, height: config.height },
      deviceScaleFactor: config.dpr, serviceWorkers: 'block',
    });
    try {
      await context.route('**/*', route => new URL(route.request().url()).origin === url.origin
        ? route.continue() : route.abort());
      const page = await context.newPage();
      page.on('pageerror', error => report.errors.push(error.message));
      page.on('console', message => { if (message.type() === 'error') report.errors.push(message.text()); });
      await page.goto(url.href, { timeout: 30000 });
      await page.waitForFunction(() => window.__ga?.renderer, undefined, { timeout: 30000 });
      for (const theme of ['space', 'military', 'kitchen']) {
        const result = await page.evaluate(async ({ config, theme }) => {
          const { game, input, renderer, layout } = window.__ga;
          const oldTexture = renderer.gridTexture;
          input.hooks.button(`p${config.players}`);
          for (let i = 0; layout().id !== config.layout && i < 15; i++) input.hooks.button('screen');
          if (layout().id !== config.layout) throw new Error(`Layout unavailable: ${config.layout}`);
          const mapIndex = game.maps.findIndex(map => (map.theme ?? 'space') === theme);
          if (mapIndex < 0) throw new Error(`Theme unavailable: ${theme}`);
          input.hooks.selectMap(mapIndex);
          await new Promise(resolve => requestAnimationFrame(resolve));
          await new Promise(resolve => requestAnimationFrame(resolve));
          const grid = renderer.bg.children.find(child => child.label === 'board-grid');
          if (!grid) throw new Error('Grid layer missing');
          const texture = grid.texture;
          const canvas = texture.source.resource;
          const width = game.w * 32, height = game.h * 32;
          const resolution = canvas.width / (width + 2);
          const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
          let strayPixels = 0, missingLines = 0;
          for (let y = 0; y < canvas.height; y++) {
            const wy = (y + 0.5) / resolution - 1;
            if (wy < 2 || wy > height - 2 || Math.abs(wy - Math.round(wy / 32) * 32) <= 2) continue;
            for (let x = 0; x < canvas.width; x++) {
              const wx = (x + 0.5) / resolution - 1;
              if (wx < 2 || wx > width - 2 || Math.abs(wx - Math.round(wx / 32) * 32) <= 2) continue;
              if (pixels[(y * canvas.width + x) * 4 + 3]) strayPixels++;
            }
          }
          const alphaAt = (x, y) => pixels[(Math.floor((y + 1) * resolution) * canvas.width
            + Math.floor((x + 1) * resolution)) * 4 + 3];
          for (let x = 0; x <= game.w; x++) if (!alphaAt(x * 32, 16)) missingLines++;
          for (let y = 0; y <= game.h; y++) if (!alphaAt(16, y * 32)) missingLines++;
          const dimensionsMatch = grid.x === -1 && grid.y === -1
            && Math.abs(grid.width - width - 2) < 0.001
            && Math.abs(grid.height - height - 2) < 0.001;
          return {
            layout: layout().id, theme, resolution, strayPixels, missingLines, dimensionsMatch,
            previousTextureDestroyed: !!oldTexture?.destroyed,
            textureSize: [canvas.width, canvas.height],
          };
        }, { config, theme });
        report.cases.push({ ...config, ...result });
        if (result.strayPixels || result.missingLines || !result.dimensionsMatch || !result.previousTextureDestroyed) {
          throw new Error(`Grid regression: ${JSON.stringify(result)}`);
        }
      }
    } finally {
      await context.close();
    }
  }
  report.ok = report.cases.length === 9 && report.errors.length === 0;
  return report;
}
