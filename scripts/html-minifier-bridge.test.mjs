import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseAllDocuments } from 'yaml';

const req = createRequire(import.meta.url);
const bundler = createRequire(req.resolve('@docusaurus/bundler/package.json'));
const bridge = bundler('html-minifier-terser');
const bridgeManifest = bundler('html-minifier-terser/package.json');
const template =
  '<!doctype html><html><head><title>Fixture</title></head><body><!-- keep --><main class="sample"> Hello  world </main></body></html>';

test('the frozen graph contains no original html-minifier-terser package', () => {
  const graphs = parseAllDocuments(readFileSync(new URL('../pnpm-lock.yaml', import.meta.url), 'utf8'));
  for (const graph of graphs) {
    assert.deepEqual(graph.errors, []);
    const keys = Object.keys(graph.toJSON().packages ?? {});
    assert.ok(!keys.some((key) => key.startsWith('html-minifier-terser@')), keys.join(', '));
  }
  const bridgeRequire = createRequire(bundler.resolve('html-minifier-terser/package.json'));
  assert.equal(bridgeRequire('html-minifier/package.json').version, '5.6.4');
});

test('Docusaurus resolves a private bridge to the maintained HTML minifier', async () => {
  assert.equal(bridgeManifest.name, '@lingva-internal/html-minifier-bridge');
  assert.equal(bridgeManifest.dependencies['html-minifier'], '5.6.4');
  const output = await bridge.minify(template, {
    collapseWhitespace: true,
    removeComments: false,
  });
  assert.match(output, /<!-- keep -->/);
  assert.match(output, /Hello world/);
  assert.match(output, /class="sample"/);
  await assert.rejects(() => bridge.minify(null, {}));
});

test('webpack production HTML plugin still emits minified HTML', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'lingva-html-minifier-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const webpack = req('webpack');
  const HtmlWebpackPlugin = req('html-webpack-plugin');
  writeFileSync(path.join(dir, 'entry.js'), 'console.log("synthetic fixture")');
  const compiler = webpack({
    mode: 'production',
    entry: path.join(dir, 'entry.js'),
    output: { path: dir, filename: 'bundle.js' },
    plugins: [new HtmlWebpackPlugin({ templateContent: template, minify: true })],
  });
  await new Promise((resolve, reject) => {
    compiler.run((error, stats) => {
      compiler.close((closeError) => {
        if (error || closeError) reject(error || closeError);
        else if (!stats || stats.hasErrors()) reject(new Error(stats?.toString('errors-only')));
        else resolve();
      });
    });
  });
  const html = readFileSync(path.join(dir, 'index.html'), 'utf8');
  assert.match(html, /Hello world/);
  assert.match(html, /bundle\.js/);
  assert.doesNotMatch(html, /<!-- keep -->/);
});

test('webpack generic HTML minimizer delegates and honors options', async () => {
  const { htmlMinifierTerser } = req('minimizer-webpack-plugin');
  const output = await htmlMinifierTerser({ 'fixture.html': template }, undefined, {
    removeComments: false,
  });
  assert.match(output.code, /Hello world/);
  assert.match(output.code, /<!-- keep -->/);
});
