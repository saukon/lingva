import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parse, parseAllDocuments } from 'yaml';

const root = new URL('../', import.meta.url);
const at = (name) => new URL(name, root);
function from(parent, dependency) {
  const resolver = createRequire(parent);
  try {
    return resolver.resolve(`${dependency}/package.json`);
  } catch (error) {
    if (error.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') throw error;
    let dir = path.dirname(resolver.resolve(dependency));
    while (path.dirname(dir) !== dir) {
      try {
        const candidate = path.join(dir, 'package.json');
        if (JSON.parse(readFileSync(candidate, 'utf8')).name === dependency) return candidate;
      } catch (cause) {
        if (cause.code !== 'ENOENT') throw cause;
      }
      dir = path.dirname(dir);
    }
    throw error;
  }
}
const version = (manifest) => JSON.parse(readFileSync(manifest, 'utf8')).version;
const nuxt = from(at('examples/nuxt-starter/package.json'), 'nuxt');
const nitro = from(from(nuxt, '@nuxt/nitro-server'), 'nitropack');

test('the lockfile contains no vulnerable minifier package identity or audit ignores', () => {
  const workspace = parse(readFileSync(at('pnpm-workspace.yaml'), 'utf8'));
  assert.deepEqual(workspace.auditConfig?.ignoreGhsas ?? [], []);
  const graphs = parseAllDocuments(readFileSync(at('pnpm-lock.yaml'), 'utf8')).map((doc) => {
    assert.deepEqual(doc.errors, []);
    return doc.toJSON();
  });
  const names = graphs.flatMap((graph) => Object.keys(graph.packages ?? {}));
  assert.ok(!names.some((name) => /^html-minifier-terser@\d/.test(name)));
  assert.ok(names.includes('tar@8.2.2'));
  assert.ok(names.includes('vite@8.1.7'));
  assert.ok(names.includes('@nuxt/vite-server@4.7.0'));
  assert.ok(names.includes('serialize-javascript@7.1.6'));
  assert.ok(!names.some((name) => name === '@nuxt/vite-server@4.6.4' || name === 'serialize-javascript@7.1.3'));
  assert.ok(!names.some((name) => name === 'vite@8.1.5' || name === 'tar@7.5.22'));
});

test('Nuxt uses the patched Vite server and Terser serializer with normal serialization', () => {
  assert.equal(version(from(nuxt, '@nuxt/vite-server')), '4.7.0');
  const terser = from(nitro, '@rollup/plugin-terser');
  assert.equal(version(from(terser, 'serialize-javascript')), '7.1.6');
  const serialize = createRequire(terser)('serialize-javascript');
  assert.deepEqual(JSON.parse(serialize({ text: '<tag>', count: 2 })), { text: '<tag>', count: 2 });
});

test('the installed native archive consumer retains normal archive round trips', async (t) => {
  const nodePreGyp = from(from(nitro, '@vercel/nft'), '@mapbox/node-pre-gyp');
  const requireFromParent = createRequire(nodePreGyp);
  const tar = requireFromParent('tar');
  assert.equal(version(from(nodePreGyp, 'tar')), '8.2.2');
  const dir = mkdtempSync(path.join(tmpdir(), 'lingva-dev-archive-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'output'));
  writeFileSync(path.join(dir, 'fixture.txt'), 'ordinary synthetic archive contents');
  const file = path.join(dir, 'fixture.tar.gz');
  await tar.create({ cwd: dir, file, gzip: true }, ['fixture.txt']);
  await tar.extract({ cwd: path.join(dir, 'output'), file });
  assert.equal(readFileSync(path.join(dir, 'output', 'fixture.txt'), 'utf8'), 'ordinary synthetic archive contents');
});

test('the installed SVG optimizer handles ordinary CSS selectors', () => {
  const require = createRequire(import.meta.url);
  const { optimize } = require('svgo');
  const result = optimize(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><style>.square { fill: #ff0000 }</style><rect class="square" width="20" height="20"/></svg>'
  );
  assert.equal(typeof result.data, 'string');
  assert.match(result.data, /<svg/);
  assert.match(result.data, /(?:<path|<rect)/);
  assert.match(result.data, /(?:#f00|red|#ff0000)/);
});

test('the installed readdir-glob matcher keeps standard pattern semantics', () => {
  const archive = from(nitro, 'archiver');
  const globParent = from(archive, 'readdir-glob');
  const { Minimatch } = createRequire(globParent)('minimatch');
  assert.equal(version(from(globParent, 'minimatch')), '11.0.30');
  const matcher = new Minimatch('src/**/*.ts');
  assert.ok(matcher.match('src/one.ts'));
  assert.ok(matcher.match('src/deep/two.ts'));
  assert.ok(!matcher.match('src/three.js'));
});
