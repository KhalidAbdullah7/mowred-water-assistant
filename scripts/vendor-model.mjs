// node scripts/vendor-model.mjs [--check]
// Copies the pinned wasm runtime and the licences into docs/vendor, and records the pinned library that the worker downloads.
// --check verifies docs/vendor against the manifest and the pinned lockfile without writing.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { at, exists, readJson, stringify, writeText } from './lib.mjs';

const VENDOR = 'docs/vendor';
const MAX_BYTES = 50_000_000;
const PIN = {
  transformers: '4.3.2',
  transformersBundle: 'transformers.min.js',
  onnxruntimeBundle: 'ort-wasm-simd-threaded.asyncify.mjs',
  onnxruntimeWasm: 'ort-wasm-simd-threaded.asyncify.wasm',
  modelId: 'onnx-community/LFM3-1.7B-ONNX',
  modelRevision: '65693412fd6c53fe9bddcebf5e0a99fa08f2a870',
  modelDtype: 'q4f16',
};
const MIT_ONNXRUNTIME = `MIT License

Copyright (c) Microsoft Corporation. All rights reserved.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;
const LICENSE_SOURCES = [
  { name: '@huggingface/transformers', file: 'node_modules/@huggingface/transformers/LICENSE', out: 'LICENSE-transformers.txt' },
  { name: '@huggingface/tokenizers', file: 'node_modules/@huggingface/tokenizers/LICENSE', out: 'LICENSE-tokenizers.txt' },
  { name: '@huggingface/jinja', file: 'node_modules/@huggingface/jinja/LICENSE', out: 'LICENSE-jinja.txt' },
  { name: 'onnxruntime-web', file: null, out: 'LICENSE-onnxruntime.txt', text: MIT_ONNXRUNTIME },
  { name: 'flatbuffers', file: 'node_modules/flatbuffers/LICENSE', out: 'LICENSE-flatbuffers.txt' },
  { name: 'long', file: 'node_modules/long/LICENSE', out: 'LICENSE-long.txt' },
  { name: 'platform', file: 'node_modules/platform/LICENSE', out: 'LICENSE-platform.txt' },
  { name: 'protobufjs', file: 'node_modules/protobufjs/LICENSE', out: 'LICENSE-protobufjs.txt' },
];
const NOTICES = [
  ['@huggingface/transformers', '4.3.2', 'Apache-2.0'],
  ['@huggingface/tokenizers', '0.2.0', 'Apache-2.0'],
  ['@huggingface/jinja', '0.5.13', 'MIT'],
  ['onnxruntime-web', '1.31.0-dev.20260914-8d85527a0', 'MIT'],
  ['onnxruntime-common', '1.30.0', 'MIT'],
  ['flatbuffers', '25.9.23', 'Apache-2.0'],
  ['guid-typescript', '1.0.9', 'ISC'],
  ['long', '5.3.2', 'Apache-2.0'],
  ['platform', '1.3.6', 'MIT'],
  ['protobufjs', '7.6.6', 'BSD-3-Clause'],
];

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function checkPins() {
  const pkg = readJson('package.json');
  const lock = readJson('package-lock.json');
  const dep = pkg.dependencies?.['@huggingface/transformers'];
  if (dep !== PIN.transformers) throw new Error(`package.json must pin @huggingface/transformers to ${PIN.transformers}, found ${dep}`);
  const tf = lock.packages?.['node_modules/@huggingface/transformers'];
  if (!tf || tf.version !== PIN.transformers) throw new Error('package-lock.json does not resolve @huggingface/transformers 4.3.2');
  const ort = lock.packages?.['node_modules/onnxruntime-web'];
  if (!ort?.version || ort.version !== '1.31.0-dev.20260914-8d85527a0') throw new Error('package-lock.json does not resolve the pinned onnxruntime-web build');
  return { ortVersion: ort.version, lock };
}

function sourceFiles(ortVersion) {
  const files = [];
  const bundle = at('node_modules/@huggingface/transformers/dist/' + PIN.transformersBundle);
  if (!fs.existsSync(bundle)) throw new Error('Run npm ci first: transformers bundle is missing');
  const bundleText = fs.readFileSync(bundle, 'utf8');
  if (!bundleText.includes(PIN.onnxruntimeBundle) || !bundleText.includes(PIN.onnxruntimeWasm)) {
    throw new Error('The pinned transformers bundle no longer resolves the expected asyncify wasm runtime');
  }
  if (/^\s*import\s+.*from\s+["'](?:onnxruntime|[^./])/m.test(bundleText)) throw new Error('The transformer bundle is not standalone');
  for (const [out, pkgName] of [[PIN.onnxruntimeBundle, 'onnxruntime-web'], [PIN.onnxruntimeWasm, 'onnxruntime-web']]) {
    const file = at(`node_modules/onnxruntime-web/dist/${out}`);
    if (!fs.existsSync(file)) throw new Error(`Run npm ci first: ${file} is missing`);
    files.push({ out, source: `node_modules/onnxruntime-web/dist/${out}`, package: pkgName, version: ortVersion, license: 'MIT', bytes: fs.readFileSync(file) });
  }
  for (const lic of LICENSE_SOURCES) {
    const known = NOTICES.find(([name]) => name === lic.name);
    if (!known) throw new Error(`Missing notice entry for ${lic.name}`);
    const [, version, license] = known;
    if (lic.file) {
      const file = at(lic.file);
      if (!fs.existsSync(file)) throw new Error(`Missing licence file ${lic.file}`);
      files.push({ out: lic.out, source: lic.file, package: lic.name, version, license, bytes: fs.readFileSync(file) });
    } else {
      files.push({ out: lic.out, source: 'ONNX Runtime web licence (MIT), pinned package has no LICENSE file', package: lic.name, version, license, bytes: Buffer.from(lic.text) });
    }
  }
  return files;
}

// The worker downloads this file and checks it against the same hash before running it.
function librarySource() {
  const bytes = fs.readFileSync(at('node_modules/@huggingface/transformers/dist/' + PIN.transformersBundle));
  return { url: `https://cdn.jsdelivr.net/npm/@huggingface/transformers@${PIN.transformers}/dist/${PIN.transformersBundle}`, bytes: bytes.length, sha256: sha256(bytes), license: 'Apache-2.0' };
}

function buildManifest(files, ortVersion) {
  const entries = files.map((f) => ({
    path: f.out,
    source: f.source,
    package: f.package,
    version: f.version ?? (f.package.startsWith('@huggingface') ? PIN.transformers : ortVersion),
    bytes: f.bytes.length,
    sha256: sha256(f.bytes),
    license: f.license,
  }));
  for (const e of entries) if (e.bytes >= MAX_BYTES) throw new Error(`${e.path} is ${e.bytes} bytes, at or above the ${MAX_BYTES} limit`);
  return {
    schemaVersion: 1,
    model: { id: PIN.modelId, revision: PIN.modelRevision, dtype: PIN.modelDtype, license: 'LFM Open License v1.0 (see the pinned model card)' },
    runtime: { transformers: PIN.transformers, onnxruntimeWeb: ortVersion, bundle: PIN.transformersBundle, wasmRuntime: PIN.onnxruntimeBundle, wasmBinary: PIN.onnxruntimeWasm },
    library: librarySource(),
    maxFileBytes: MAX_BYTES,
    notices: NOTICES.map(([name, version, license]) => ({ name, version, license })),
    files: entries,
  };
}

function verifyVendor() {
  const manifestFile = at(`${VENDOR}/manifest.json`);
  if (!exists(`${VENDOR}/manifest.json`)) throw new Error('docs/vendor/manifest.json is missing; run node scripts/vendor-model.mjs');
  const manifest = readJson(`${VENDOR}/manifest.json`);
  if (manifest.model?.revision !== PIN.modelRevision || manifest.runtime?.transformers !== PIN.transformers || manifest.runtime?.onnxruntimeWeb !== '1.31.0-dev.20260914-8d85527a0') {
    throw new Error('docs/vendor/manifest.json has the wrong pinned revisions');
  }
  const actual = fs.readdirSync(at(VENDOR)).sort();
  const expected = [...manifest.files.map((f) => f.path), 'manifest.json'].sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`docs/vendor contents differ from manifest:\nactual ${actual.join(', ')}\nexpected ${expected.join(', ')}`);
  for (const entry of manifest.files) {
    if (!/^[A-Za-z0-9._-]+$/.test(entry.path)) throw new Error(`Unsafe vendor path ${entry.path}`);
    if (/\.map$|\.node$|\.exe$|\.dll$/i.test(entry.path)) throw new Error(`Forbidden vendor file ${entry.path}`);
    const bytes = fs.readFileSync(at(`${VENDOR}/${entry.path}`));
    if (bytes.length >= MAX_BYTES) throw new Error(`${entry.path} is at or above ${MAX_BYTES} bytes`);
    if (bytes.length !== entry.bytes) throw new Error(`${entry.path} has ${bytes.length} bytes, manifest says ${entry.bytes}`);
    if (sha256(bytes) !== entry.sha256) throw new Error(`${entry.path} hash does not match the manifest`);
  }
  return manifest;
}

const pins = checkPins();
if (process.argv.includes('--check')) {
  const manifest = verifyVendor();
  // If node_modules is present, confirm the committed files are still reproducible from it.
  if (fs.existsSync(at('node_modules/@huggingface/transformers'))) {
    const fresh = buildManifest(sourceFiles(pins.ortVersion), pins.ortVersion);
    if (JSON.stringify(fresh) !== JSON.stringify(manifest)) throw new Error('docs/vendor does not match a fresh vendor build; run node scripts/vendor-model.mjs');
  }
  console.log(`docs/vendor: ${manifest.files.length} files match the pinned manifest (${manifest.runtime.transformers}, ${manifest.runtime.onnxruntimeWeb})`);
} else {
  const files = sourceFiles(pins.ortVersion);
  const manifest = buildManifest(files, pins.ortVersion);
  const dir = at(VENDOR);
  fs.mkdirSync(dir, { recursive: true });
  const keep = new Set([...manifest.files.map((f) => f.path), 'manifest.json']);
  for (const name of fs.readdirSync(dir)) if (!keep.has(name) && fs.statSync(path.join(dir, name)).isFile()) fs.rmSync(path.join(dir, name));
  for (const f of files) fs.writeFileSync(path.join(dir, f.out), f.bytes);
  writeText(`${VENDOR}/manifest.json`, stringify(manifest));
  verifyVendor();
  console.log(`docs/vendor: wrote ${manifest.files.length} files and manifest.json (${manifest.files.reduce((n, f) => n + f.bytes, 0)} bytes)`);
}
