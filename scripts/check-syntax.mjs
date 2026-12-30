#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function collectJsFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectJsFiles(full));
    } else if (entry.isFile() && /\.(?:js|mjs)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const files = [
  path.join(ROOT, 'server.js'),
  path.join(ROOT, 'demo-extractor', 'verdict_engine.mjs'),
  ...collectJsFiles(path.join(ROOT, 'server')),
  ...collectJsFiles(path.join(ROOT, 'public', 'js')),
  path.join(ROOT, 'public', 'firebase-client.js'),
  path.join(ROOT, 'public', 'radar-map.js'),
  path.join(ROOT, 'public', 'personal-map-advice.js'),
  path.join(ROOT, 'public', 'sw.js'),
].filter((file) => fs.existsSync(file));

let failed = 0;
for (const file of files) {
  const rel = path.relative(ROOT, file);
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (err) {
    failed += 1;
    console.error(`SYNTAX FAIL: ${rel}`);
    const stderr = String(err?.stderr || err?.message || '').trim();
    if (stderr) console.error(stderr);
  }
}

if (failed > 0) {
  console.error(`\nSyntax check failed: ${failed} of ${files.length} files had errors.`);
  process.exit(1);
}

console.log(`Syntax check PASSED: ${files.length} JS files verified cleanly.`);
