#!/usr/bin/env node
/**
 * Download raw CS2 test demo fixtures (.dem / .dem.bz2) from the public
 * GitHub Release into /demo-extractor/tests/fixtures/raw/ (gitignored).
 *
 * Automatically discovers every .dem / .dem.bz2 asset attached to the release,
 * so adding new maps to the release requires zero code changes.
 *
 * Usage:
 *   npm run demos:fetch
 *   node scripts/fetch-test-demos.mjs --dry-run
 *   node scripts/fetch-test-demos.mjs --only=Dust2
 *   node scripts/fetch-test-demos.mjs --force
 */

import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const DEFAULT_REPO = 'MamadTheGreat/CS2';
const DEFAULT_TAG = 'Test-Demo-Fixture';
const RAW_DIR = path.join(ROOT, 'demo-extractor', 'tests', 'fixtures', 'raw');
const DEMO_EXT_RE = /\.(?:dem|dem\.bz2|bz2)$/i;
const SAFE_NAME_RE = /^[a-zA-Z0-9._-]+$/;
const ALLOWED_HOSTS = new Set([
  'api.github.com',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

function parseArgs(argv) {
  const opts = {
    repo: DEFAULT_REPO,
    tag: DEFAULT_TAG,
    only: '',
    force: false,
    dryRun: false,
  };
  for (const arg of argv) {
    if (arg === '--force') opts.force = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg.startsWith('--only=')) opts.only = arg.slice('--only='.length).trim().toLowerCase();
    else if (arg.startsWith('--repo=')) opts.repo = arg.slice('--repo='.length).trim();
    else if (arg.startsWith('--tag=')) opts.tag = arg.slice('--tag='.length).trim();
  }
  return opts;
}

function assertAllowedUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsed.hostname)) {
    throw new Error(`Refusing disallowed URL host: ${parsed.hostname}`);
  }
  return parsed.toString();
}

function formatMb(bytes) {
  return `${(Number(bytes || 0) / (1024 * 1024)).toFixed(2)} MB`;
}

async function fetchReleaseAssets({ repo, tag }) {
  const apiUrl = assertAllowedUrl(
    `https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`
  );
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'matchmind-cs2-demo-fetcher',
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const res = await fetch(apiUrl, { headers, redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`GitHub Release API returned HTTP ${res.status} for ${repo}@${tag}`);
  }
  const release = await res.json();
  const assets = Array.isArray(release.assets) ? release.assets : [];
  return {
    htmlUrl: release.html_url || `https://github.com/${repo}/releases/tag/${tag}`,
    assets: assets.filter((a) => DEMO_EXT_RE.test(String(a?.name || ''))),
  };
}

async function downloadAsset(asset, destPath) {
  const downloadUrl = assertAllowedUrl(asset.browser_download_url);
  const partPath = `${destPath}.part`;
  const headers = { 'User-Agent': 'matchmind-cs2-demo-fetcher' };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  const res = await fetch(downloadUrl, { headers, redirect: 'follow' });
  if (!res.ok || !res.body) {
    throw new Error(`Download failed for ${asset.name}: HTTP ${res.status}`);
  }

  const total = Number(asset.size || res.headers.get('content-length') || 0);
  let received = 0;
  let lastLoggedPct = -1;

  const nodeReadable = Readable.fromWeb(res.body);
  nodeReadable.on('data', (chunk) => {
    received += chunk.length;
    if (total > 0) {
      const pct = Math.floor((received / total) * 100);
      if (pct >= lastLoggedPct + 25 || pct === 100) {
        lastLoggedPct = pct;
        console.log(`  ... ${asset.name}: ${pct}% (${formatMb(received)} / ${formatMb(total)})`);
      }
    }
  });

  await pipeline(nodeReadable, fs.createWriteStream(partPath));
  const stat = fs.statSync(partPath);
  if (total > 0 && stat.size !== total) {
    fs.rmSync(partPath, { force: true });
    throw new Error(`Size mismatch for ${asset.name}: got ${stat.size} bytes, expected ${total}`);
  }
  fs.renameSync(partPath, destPath);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(opts.repo)) {
    throw new Error(`Invalid repository format: ${opts.repo}`);
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(opts.tag)) {
    throw new Error(`Invalid release tag: ${opts.tag}`);
  }

  console.log(`Checking GitHub Release: ${opts.repo}@${opts.tag}`);
  const { htmlUrl, assets } = await fetchReleaseAssets(opts);
  const selected = opts.only
    ? assets.filter((a) => String(a.name).toLowerCase().includes(opts.only))
    : assets;

  if (!selected.length) {
    console.log(`No matching demo assets found at ${htmlUrl}`);
    return;
  }

  fs.mkdirSync(RAW_DIR, { recursive: true });
  console.log(`Release URL : ${htmlUrl}`);
  console.log(`Target dir  : ${path.relative(ROOT, RAW_DIR)}`);
  console.log(`Assets      : ${selected.length}`);

  let downloaded = 0;
  let skipped = 0;

  for (const asset of selected) {
    const safeName = path.basename(String(asset.name || ''));
    if (!SAFE_NAME_RE.test(safeName) || safeName !== asset.name) {
      console.warn(`Skipping unsafe asset name: ${asset.name}`);
      continue;
    }

    const destPath = path.join(RAW_DIR, safeName);
    const exists = fs.existsSync(destPath);
    const expectedSize = Number(asset.size || 0);
    const localSize = exists ? fs.statSync(destPath).size : -1;

    if (!opts.force && exists && (expectedSize === 0 || localSize === expectedSize)) {
      skipped += 1;
      console.log(`[SKIP] ${safeName} (${formatMb(localSize)}) — already present`);
      continue;
    }

    if (opts.dryRun) {
      console.log(`[DRY-RUN] Would download ${safeName} (${formatMb(expectedSize)})`);
      continue;
    }

    console.log(`[FETCH] ${safeName} (${formatMb(expectedSize)})`);
    await downloadAsset(asset, destPath);
    downloaded += 1;
    console.log(`[OK] ${safeName}`);
  }

  console.log(
    opts.dryRun
      ? `Done (dry-run). Ready to fetch ${selected.length - skipped} asset(s).`
      : `Done. Downloaded=${downloaded}, Skipped=${skipped}.`
  );
}

main().catch((err) => {
  console.error(`ERROR: ${err?.message || err}`);
  process.exit(1);
});
