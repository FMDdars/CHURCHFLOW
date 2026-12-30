'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const AdmZip = require('adm-zip');
const managedRuntime = require('../src/ai/managed-runtime.js');

async function withTempDirectory(run) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'churchflow-ai-archive-'));
  try { await run(directory); }
  finally { await fs.rm(directory, { recursive: true, force: true }); }
}

function writeZip(filePath, entries) {
  const zip = new AdmZip();
  for (const [name, bytes] of entries) zip.addFile(name, Buffer.from(bytes));
  zip.writeZip(filePath);
}

async function main() {
  await withTempDirectory(async (directory) => {
    const archive = path.join(directory, 'valid.zip');
    const destination = path.join(directory, 'runtime');
    writeZip(archive, [
      ['ollama.exe', 'verified-runtime-fixture'],
      ['lib/example.dll', 'fixture-library'],
    ]);

    const result = await managedRuntime.extractRuntimeArchive(archive, destination);
    assert.equal(result.hasExecutable, true, 'a valid archive must expose the expected runtime executable');
    assert.equal(result.entryCount, 2);
    assert.equal(await fs.readFile(path.join(destination, 'ollama.exe'), 'utf8'), 'verified-runtime-fixture');
    assert.equal(await fs.readFile(path.join(destination, 'lib', 'example.dll'), 'utf8'), 'fixture-library');
  });

  await withTempDirectory(async (directory) => {
    const archive = path.join(directory, 'traversal.zip');
    const destination = path.join(directory, 'runtime');
    const escaped = path.join(directory, 'outside.txt');
    writeZip(archive, [
      ['ollama.exe', 'fixture'],
      ['../outside.txt', 'must-not-escape'],
    ]);

    await managedRuntime.extractRuntimeArchive(archive, destination);
    await assert.rejects(fs.access(escaped), 'a traversal entry must never write outside the runtime destination');
    const extractedFiles = [];
    async function collectFiles(folder) {
      for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
        const entryPath = path.join(folder, entry.name);
        if (entry.isDirectory()) await collectFiles(entryPath);
        else extractedFiles.push(path.relative(destination, entryPath));
      }
    }
    await collectFiles(destination);
    assert.ok(extractedFiles.every((name) => !path.isAbsolute(name) && !name.split(path.sep).includes('..')),
      'normalised archive entries must remain inside the runtime destination');
  });

  await withTempDirectory(async (directory) => {
    const archive = path.join(directory, 'absolute.zip');
    const destination = path.join(directory, 'runtime');
    writeZip(archive, [['C:/outside.txt', 'must-not-extract']]);

    await assert.rejects(
      managedRuntime.extractRuntimeArchive(archive, destination),
      /unsafe file path/,
      'Windows absolute paths must be rejected'
    );
  });

  await withTempDirectory(async (directory) => {
    const archive = path.join(directory, 'cancelled.zip');
    const destination = path.join(directory, 'runtime');
    writeZip(archive, [['ollama.exe', 'fixture']]);
    const controller = new AbortController();
    controller.abort();

    await assert.rejects(
      managedRuntime.extractRuntimeArchive(archive, destination, () => {}, controller.signal),
      /cancelled/,
      'an already-cancelled extraction must stop before writing files'
    );
    await assert.rejects(fs.access(path.join(destination, 'ollama.exe')));
  });

  console.log('ChurchFlow managed AI archive extraction safety tests passed.');
}

main().catch((error) => {
  console.error('ChurchFlow managed AI archive extraction safety tests failed:', error);
  process.exitCode = 1;
});
