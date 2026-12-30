import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseAllDocuments } from 'yaml';
import { Worker } from 'node:worker_threads';

const req = createRequire(import.meta.url);
const bundler = createRequire(req.resolve('@docusaurus/bundler/package.json'));
const bridge = bundler('html-minifier-terser');
const bridgeManifest = bundler('html-minifier-terser/package.json');
const template =
  '<!doctype html><html><head><title>Fixture</title></head><body><!-- keep --><main class="sample"> Hello  world </main></body></html>';

test('the frozen graph contains neither regex-based HTML minifier', () => {
  const graphs = parseAllDocuments(readFileSync(new URL('../pnpm-lock.yaml', import.meta.url), 'utf8'));
  for (const graph of graphs) {
    assert.deepEqual(graph.errors, []);
    const lock = graph.toJSON();
    const keys = [...Object.keys(lock.packages ?? {}), ...Object.keys(lock.snapshots ?? {})];
    assert.ok(
      !keys.some((key) => key.startsWith('html-minifier-terser@') || key.startsWith('html-minifier@')),
      keys.join(', ')
    );
  }
  const bridgeRequire = createRequire(bundler.resolve('html-minifier-terser/package.json'));
  assert.throws(() => bridgeRequire.resolve('html-minifier'), { code: 'MODULE_NOT_FOUND' });
  assert.equal(bridgeRequire('@swc/html/package.json').version, '1.16.32');
});

test('Docusaurus resolves a private bridge to the maintained SWC HTML parser', async () => {
  assert.equal(bridgeManifest.name, '@lingva-internal/html-minifier-bridge');
  assert.equal(bridgeManifest.dependencies['@swc/html'], '1.16.32');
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

test('SSR-sensitive content remains semantically identical', async () => {
  const { parse } = await import('parse5');
  const html =
    '<!doctype html><html><head><title>Fixture</title></head><body><main class="x  y " data-label=" &amp; "><!--$--><span>  one   two </span><!--/$--><pre> a   b </pre><script type="application/json">{"label":" &amp; "}</script><script>const label = "a  b";</script><style>.x::before{content:"a  b"}</style></main></body></html>';
  const stripParents = (node) => {
    const { childNodes, content, ...data } = node;
    delete data.parentNode;
    return {
      ...data,
      ...(childNodes ? { childNodes: childNodes.map(stripParents) } : {}),
      ...(content ? { content: stripParents(content) } : {}),
    };
  };
  const output = await bridge.minify(html, { removeComments: false, minifyJS: true });
  assert.deepEqual(stripParents(parse(output)), stripParents(parse(html)));
});

test('legacy generic minimizer can invoke native parser in a worker thread', async () => {
  const modulePath = bundler.resolve('html-minifier-terser');
  const result = await new Promise((resolve, reject) => {
    const worker = new Worker(
      'const { workerData, parentPort } = require("node:worker_threads"); require(workerData.modulePath).minify(workerData.template, {collapseWhitespace:true}).then(x=>parentPort.postMessage(x), e=>{throw e})',
      { eval: true, workerData: { modulePath, template } }
    );
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', (code) => {
      if (code) reject(new Error(`HTML minifier worker exited with ${code}`));
    });
  });
  assert.match(result, /Hello world/);
});
