#!/usr/bin/env node
'use strict';

/*
 * MineAgent 26.2 one-file deployer.
 *
 * Everything this program creates stays inside the directory containing this
 * file.  The Minecraft client, Fabric, the standalone Agent, Java and Lua are
 * all kept in subdirectories of this directory.
 *
 * Parts of the Minecraft/Fabric download flow are modelled after dsh-mcl
 * (https://github.com/end876/dsh-mcl, MIT).  This file is also MIT licensed.
 */

const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = __dirname;
const MC_VERSION = '26.2';
const MC_DIR = path.join(ROOT, '.minecraft');
const VERSIONS_DIR = path.join(MC_DIR, 'versions');
const VERSION_DIR = path.join(VERSIONS_DIR, MC_VERSION);
const VERSION_JSON_PATH = path.join(VERSION_DIR, `${MC_VERSION}.json`);
const VERSION_JAR_PATH = path.join(VERSION_DIR, `${MC_VERSION}.jar`);
const LIBRARIES_DIR = path.join(MC_DIR, 'libraries');
const ASSETS_DIR = path.join(MC_DIR, 'assets');
const MODS_DIR = path.join(MC_DIR, 'mods');
const AGENT_DIR = path.join(ROOT, 'mc-connect');
const RUNTIME_DIR = path.join(ROOT, 'runtime');
const JAVA_DIR = path.join(RUNTIME_DIR, 'jre-25');
const LUA_DIR = path.join(RUNTIME_DIR, 'lua');
const DATA_DIR = path.join(ROOT, 'data', 'mc-connect');
const TEMP_ROOT = path.join(ROOT, 'temp');
const STATE_FILE = path.join(ROOT, '.mineagent-state.json');

const UA = 'MineAgentEasyDeploy/1.0';
const BMCLAPI = 'https://bmclapi2.bangbang93.com';
const GITHUB_API = 'https://api.github.com';
const FABRIC_META = 'https://meta.fabricmc.net';
const FABRIC_MAVEN = 'https://maven.fabricmc.net';
const MOJANG_MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const JAVA_ALL = 'https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json';
const BARITONE_URL = 'https://github.com/cabaletta/baritone/releases/download/v1.19.0/baritone-api-fabric-1.19.0.jar';
const AGENT_SOURCE_REPO = 'MineAgent/standalone-mc-connect';
const AGENT_SOURCE_BRANCH = 'main';
const LUA_RELEASE_BASE = 'https://github.com/dyne/luabinaries/releases/download/54f813a';

const PLAYER_NAME = 'MineAgent';
const PLAYER_UUID = '75972eac-5d1c-3cdd-98ab-d67c6bfab368';

const MANAGED_REPOS = [
  { key: 'httpdprovider', repo: 'MineAgent/HttpdProvider', id: 'httpdprovider', label: 'MGHttpdProvider' },
  { key: 'mcctl', repo: 'MineAgent/mcctl', id: 'mcctl', label: 'mcctl' },
  { key: 'cmdcraft', repo: 'MineAgent/cmdCraft', id: 'craftcmd', label: 'cmdCraft' },
  { key: 'killaura', repo: 'MineAgent/KillAura', id: 'killaura-reimpl', label: 'KillAura' },
  { key: 'events', repo: 'MineAgent/events', id: 'mc-event', label: 'MC Event Reporter' },
  { key: 'baritone-connector', repo: 'MineAgent/baritone-connector', id: 'mgbaritoneconnector', label: 'MGBaritoneConnector' },
  { key: 'noautopause', repo: 'MineAgent/noautopause', id: 'noautopause', label: 'NoAutoPause' },
  { key: 'baritone-crash-guard', repo: 'MineAgent/baritone-crash-guard', id: 'mgbaritonecrashguard', label: 'MGBaritoneCrashGuard' },
  { key: 'advanced-info-fetch', repo: 'MineAgent/AdvancedInfoFetcher', id: 'advanced-info-fetch', label: 'AdvancedInfoFetcher' },
];

const MANAGED_MOD_IDS = new Set([
  ...MANAGED_REPOS.map((item) => item.id),
  'fabric-api',
  'baritone',
]);

// Checksums are the ones published with dyne/luabinaries release 54f813a.
const LUA_DOWNLOADS = {
  'linux-x64': {
    files: [{ asset: 'lua54', dest: 'lua', sha256: 'c726db1b3edf907af6763082b2c47cdb995fb87e5456f477ba051fe1a839892c' }],
  },
  'linux-arm64': {
    files: [{
      asset: 'lua54-linux-arm64',
      dest: 'lua',
      sha256: '18cd1ef1d387fe8169cdccce9da8d4ec0323c0aad13e2820d21e9bbe4cf3853a',
    }],
  },
  'darwin-x64': {
    files: [{
      asset: 'lua54-macos-x64',
      dest: 'lua',
      sha256: 'e66b668239f9b1731e78e59c4460409f39bcba0fabbd791403d965d9054340aa',
    }],
  },
  'darwin-arm64': {
    files: [{
      asset: 'lua54-macos-arm64',
      dest: 'lua',
      sha256: 'ce7deb418e0406176982a9c5f7a416fe2dc9d4964a39f48811d17ee9c4fca651',
    }],
  },
  'win32-x64': {
    files: [
      {
        asset: 'lua54.exe',
        dest: 'lua.exe',
        sha256: '7e324c5593d4e52734747766a67d56b99ad86fc6f5b80c7ceb4a00d8d8ddc38c',
      },
      {
        asset: 'lua54.dll',
        dest: 'lua54.dll',
        sha256: '5387fc1382fcb9d11085be03a43265449fa19070f2d615818ff7f8bcdde9abe0',
      },
    ],
  },
};

const LUA_ACCEPTED = new Set(['5.1', '5.4', '5.5']);
const IS_WINDOWS = process.platform === 'win32';
const PATH_SEP = path.delimiter;
const PLATFORM_OS = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux';
const PLATFORM_ARCH = process.arch === 'x64' ? 'x86_64' : process.arch === 'ia32' ? 'x86' : process.arch === 'arm64' ? 'arm64' : process.arch;

// Set for the current run after BMCLAPI proves too slow for a large file.
let preferOfficialSource = false;

class HttpError extends Error {
  constructor(message, status, retryable, body) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.retryable = retryable;
    this.body = body;
  }
}

function info(message) {
  console.log(message);
}

function warn(message) {
  console.warn(message);
}

function step(message) {
  console.log(`\n${message}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomToken() {
  return `${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}

function errorText(error) {
  return error instanceof Error ? error.message : String(error);
}

async function exists(file) {
  try {
    await fsp.access(file);
    return true;
  } catch {
    return false;
  }
}

function existsSync(file) {
  try {
    fs.accessSync(file);
    return true;
  } catch {
    return false;
  }
}

async function ensureDir(dir) {
  await fsp.mkdir(dir, { recursive: true });
}

async function isDirectory(dir) {
  try {
    return (await fsp.stat(dir)).isDirectory();
  } catch {
    return false;
  }
}

function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

class Progress {
  constructor(label, total) {
    this.label = label;
    this.total = Math.max(0, total);
    this.done = 0;
    this.lastPrinted = 0;
    this.finished = false;
  }

  tick(amount = 1) {
    this.done += amount;
    if (this.total < 5) return;
    const now = Date.now();
    if (now - this.lastPrinted >= 2000 || this.done >= this.total) {
      this.print();
      this.lastPrinted = now;
    }
  }

  print() {
    console.log(`  ${this.label} ${this.done}/${this.total}`);
  }

  finish() {
    if (this.finished) return;
    this.finished = true;
    if (this.total >= 5) this.print();
    else console.log(`  ${this.label} ${this.done}/${this.total}`);
  }
}

async function runPool(items, concurrency, worker) {
  let next = 0;
  let failure = null;
  const count = Math.max(1, Math.min(concurrency, items.length || 1));
  const runners = Array.from({ length: count }, async () => {
    while (!failure) {
      const index = next++;
      if (index >= items.length) return;
      try {
        await worker(items[index], index);
      } catch (error) {
        failure = error;
      }
    }
  });
  await Promise.all(runners);
  if (failure) throw failure;
}

async function hashFile(file, algorithm) {
  return await new Promise((resolve, reject) => {
    const hash = crypto.createHash(algorithm);
    const stream = fs.createReadStream(file);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function digestBuffer(buffer, algorithm) {
  return crypto.createHash(algorithm).update(buffer).digest('hex');
}

async function fileMatches(file, { sha1, sha256, size } = {}) {
  let stat;
  try {
    stat = await fsp.stat(file);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;
  if (Number.isFinite(size) && stat.size !== size) return false;
  if (!sha1 && !sha256) return true;
  if (sha1) {
    if ((await hashFile(file, 'sha1')) !== sha1.toLowerCase()) return false;
  }
  if (sha256) {
    if ((await hashFile(file, 'sha256')) !== sha256.toLowerCase()) return false;
  }
  return true;
}

async function replaceFile(src, dest) {
  await ensureDir(path.dirname(dest));
  try {
    await fsp.rename(src, dest);
  } catch (error) {
    if (error.code === 'EEXIST' || error.code === 'EPERM' || error.code === 'ENOTEMPTY') {
      await fsp.rm(dest, { recursive: true, force: true });
      await fsp.rename(src, dest);
    } else {
      throw error;
    }
  }
}

async function writeFileAtomic(file, data) {
  await ensureDir(path.dirname(file));
  const temp = `${file}.tmp-${randomToken()}`;
  await fsp.writeFile(temp, data);
  try {
    await replaceFile(temp, file);
  } catch (error) {
    await fsp.rm(temp, { force: true }).catch(() => {});
    throw error;
  }
}

function normalizeEntryPath(name) {
  const normalized = String(name).replace(/\\/g, '/');
  if (!normalized || normalized.includes('\0')) throw new Error('压缩包包含非法路径');
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
    throw new Error(`压缩包包含绝对路径：${name}`);
  }
  const parts = normalized.split('/').filter((part) => part && part !== '.');
  if (parts.some((part) => part === '..')) throw new Error(`压缩包包含上级目录：${name}`);
  return parts;
}

function safeJoin(base, parts) {
  const dest = path.join(base, ...parts);
  if (!isInside(base, dest)) throw new Error(`路径越界：${parts.join('/')}`);
  return dest;
}

function parseZip(buffer) {
  let eocd = -1;
  const lowest = Math.max(0, buffer.length - 22 - 0xffff);
  for (let offset = buffer.length - 22; offset >= lowest; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0) throw new Error('不是有效的 ZIP 文件');
  const total = buffer.readUInt16LE(eocd + 10);
  const cdSize = buffer.readUInt32LE(eocd + 12);
  const cdOffset = buffer.readUInt32LE(eocd + 16);
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new Error('暂不支持 ZIP64 文件');
  }
  if (cdOffset + cdSize > buffer.length) throw new Error('ZIP 中央目录损坏');

  const entries = [];
  let cursor = cdOffset;
  for (let i = 0; i < total; i += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('ZIP 中央目录项损坏');
    }
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const compSize = buffer.readUInt32LE(cursor + 20);
    const uncompSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const externalAttrs = buffer.readUInt32LE(cursor + 38);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    if (compSize === 0xffffffff || uncompSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new Error('暂不支持 ZIP64 文件');
    }
    if (cursor + 46 + nameLen + extraLen + commentLen > buffer.length) throw new Error('ZIP 文件名越界');
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    entries.push({ name, flags, method, compSize, uncompSize, externalAttrs, localOffset });
    cursor += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function readZipEntryFromBuffer(buffer, entries, wanted) {
  const entry = entries.find((item) => item.name === wanted);
  if (!entry) return null;
  if (entry.flags & 0x1) throw new Error('不支持加密的 ZIP 条目');
  const offset = entry.localOffset;
  if (offset + 30 > buffer.length || buffer.readUInt32LE(offset) !== 0x04034b50) {
    throw new Error('ZIP 本地文件头损坏');
  }
  const nameLen = buffer.readUInt16LE(offset + 26);
  const extraLen = buffer.readUInt16LE(offset + 28);
  const start = offset + 30 + nameLen + extraLen;
  const end = start + entry.compSize;
  if (end > buffer.length) throw new Error('ZIP 数据越界');
  const compressed = buffer.subarray(start, end);
  let data;
  if (entry.method === 0) data = compressed;
  else if (entry.method === 8) data = zlib.inflateRawSync(compressed);
  else throw new Error(`不支持的 ZIP 压缩方式：${entry.method}`);
  if (data.length !== entry.uncompSize) throw new Error('ZIP 解压长度不符');
  return data;
}

async function extractZip(buffer, destination) {
  const entries = parseZip(buffer);
  await ensureDir(destination);
  for (const entry of entries) {
    if (entry.name.endsWith('/')) continue;
    const parts = normalizeEntryPath(entry.name);
    if (parts.length === 0) continue;
    const dest = safeJoin(destination, parts);
    await ensureDir(path.dirname(dest));
    const data = readZipEntryFromBuffer(buffer, entries, entry.name);
    if (data === null) throw new Error(`找不到 ZIP 条目：${entry.name}`);
    await fsp.writeFile(dest, data);
    const mode = (entry.externalAttrs >>> 16) & 0o777;
    if (mode & 0o111) await fsp.chmod(dest, extraMode(mode)).catch(() => {});
  }
}

function extraMode(mode) {
  return (mode & 0o777) | 0o600;
}

async function readJarModId(file) {
  let stat;
  try {
    stat = await fsp.stat(file);
  } catch {
    return null;
  }
  if (!stat.isFile() || stat.size > 200 * 1024 * 1024) return null;
  const buffer = await fsp.readFile(file);
  const entries = parseZip(buffer);
  const data = readZipEntryFromBuffer(buffer, entries, 'fabric.mod.json');
  if (!data) return null;
  try {
    const meta = JSON.parse(data.toString('utf8').replace(/^\uFEFF/, ''));
    return typeof meta.id === 'string' ? meta.id : null;
  } catch {
    return null;
  }
}

function baseHeaders(extra = {}) {
  const headers = { 'User-Agent': UA, ...extra };
  return headers;
}

async function responseError(res, url) {
  const text = await res.text().catch(() => '');
  const body = text.slice(0, 500).replace(/\s+/g, ' ').trim();
  const rateRemaining = res.headers.get('x-ratelimit-remaining');
  if (res.status === 403 && rateRemaining === '0') {
    return new HttpError(
      `GitHub API 访问限额已用完（${url}）。可设置 GITHUB_TOKEN 后重试`,
      403,
      false,
      body,
    );
  }
  const retryable = res.status === 408 || res.status === 425 || res.status === 429 || res.status >= 500;
  return new HttpError(`HTTP ${res.status} ${res.statusText}：${url}${body ? ` (${body})` : ''}`, res.status, retryable, body);
}

async function fetchBuffer(url, { timeoutMs = 30000, tries = 3, headers = {}, github = false } = {}) {
  let lastError = null;
  for (let attempt = 1; attempt <= tries; attempt += 1) {
    try {
      const requestHeaders = baseHeaders(headers);
      if (github) {
        requestHeaders.Accept = 'application/vnd.github+json';
        requestHeaders['X-GitHub-Api-Version'] = '2022-11-28';
        if (process.env.GITHUB_TOKEN) requestHeaders.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
      }
      const res = await fetch(url, {
        headers: requestHeaders,
        redirect: 'follow',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw await responseError(res, url);
      return Buffer.from(await res.arrayBuffer());
    } catch (error) {
      lastError = error;
      const retryable = !(error instanceof HttpError) || error.retryable;
      if (!retryable || attempt === tries) break;
      await sleep(900 * attempt * attempt);
    }
  }
  throw new Error(`无法获取 ${url}：${errorText(lastError)}`);
}

async function fetchFirst(urls, options = {}) {
  let lastError = null;
  for (const url of preferSources(urls)) {
    try {
      return await fetchBuffer(url, options);
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(errorText(lastError) || '所有下载源均失败');
}

async function fetchJsonAny(urls, options = {}) {
  const data = await fetchFirst(urls, options);
  return JSON.parse(data.toString('utf8').replace(/^\uFEFF/, ''));
}

function mirrorUrls(officialUrl) {
  const urls = [];
  try {
    const parsed = new URL(officialUrl);
    const host = parsed.hostname;
    const pathWithQuery = `${parsed.pathname}${parsed.search}`;
    if (
      host === 'piston-meta.mojang.com' ||
      host === 'launchermeta.mojang.com' ||
      host === 'launcher.mojang.com' ||
      host === 'piston-data.mojang.com'
    ) {
      urls.push(`${BMCLAPI}${pathWithQuery}`);
    } else if (host === 'resources.download.minecraft.net') {
      urls.push(`${BMCLAPI}/assets${parsed.pathname}`);
    } else if (host === 'libraries.minecraft.net') {
      urls.push(`${BMCLAPI}/maven${parsed.pathname}`);
    } else if (host === 'meta.fabricmc.net') {
      urls.push(`${BMCLAPI}/fabric-meta${parsed.pathname}${parsed.search}`);
    } else if (host === 'maven.fabricmc.net') {
      urls.push(`${BMCLAPI}/maven${parsed.pathname}`);
    }
  } catch {
    /* Keep the official URL as the only source. */
  }
  if (!urls.includes(officialUrl)) urls.push(officialUrl);
  return urls;
}

function isBmclApiUrl(value) {
  try {
    return new URL(value).hostname.toLowerCase() === 'bmclapi2.bangbang93.com';
  } catch {
    return false;
  }
}

function preferSources(urls) {
  const unique = [...new Set(urls)];
  if (!preferOfficialSource) return unique;
  return [
    ...unique.filter((url) => !isBmclApiUrl(url)),
    ...unique.filter((url) => isBmclApiUrl(url)),
  ];
}

async function downloadFile(urls, dest, options = {}) {
  const {
    sha1,
    sha256,
    size,
    timeoutMs = 600000,
    tries = 3,
    headers = {},
    label = path.basename(dest),
  } = options;
  let lastError = null;
  await ensureDir(path.dirname(dest));
  const part = `${dest}.part-${randomToken()}`;
  for (let urlIndex = 0; urlIndex < urls.length; urlIndex += 1) {
    const url = urls[urlIndex];
    for (let attempt = 1; attempt <= tries; attempt += 1) {
      let response;
      let speedTimer = null;
      let totalTimer = null;
      let abortReason = null;
      let bytes = 0;
      let bodyStartedAt = 0;
      const attemptStartedAt = Date.now();
      const controller = new AbortController();
      try {
        totalTimer = setTimeout(() => {
          abortReason = 'timeout';
          controller.abort();
        }, timeoutMs);
        response = await fetch(url, {
          headers: baseHeaders(headers),
          redirect: 'follow',
          signal: controller.signal,
        });
        if (!response.ok) throw await responseError(response, url);
        if (!response.body) throw new Error('下载响应没有内容');
        bodyStartedAt = Date.now();
        // A mirror must not make a large download unusably slow.  Only the
        // mirror is ever speed-aborted, and only when another URL is left to
        // fall back to; a slow official source is never downgraded to a mirror.
        if (isBmclApiUrl(url) && urlIndex < urls.length - 1) {
          speedTimer = setInterval(() => {
            const elapsed = (Date.now() - bodyStartedAt) / 1000;
            if (elapsed >= 10 && bytes < 128 * 1024 * elapsed) {
              abortReason = 'slow';
              controller.abort();
            }
          }, 1000);
          speedTimer.unref?.();
        }
        const sha1Hash = crypto.createHash('sha1');
        const sha256Hash = crypto.createHash('sha256');
        const tap = new Transform({
          transform(chunk, _encoding, callback) {
            sha1Hash.update(chunk);
            sha256Hash.update(chunk);
            bytes += chunk.length;
            callback(null, chunk);
          },
        });
        await pipeline(Readable.fromWeb(response.body), tap, fs.createWriteStream(part));
        const gotSha1 = sha1Hash.digest('hex');
        const gotSha256 = sha256Hash.digest('hex');
        if (Number.isFinite(size) && bytes !== size) {
          throw new Error(`下载大小不符（${label}：期望 ${size}，实际 ${bytes}）`);
        }
        if (sha1 && gotSha1 !== sha1.toLowerCase()) {
          throw new Error(`SHA-1 校验失败（${label}）`);
        }
        if (sha256 && gotSha256 !== sha256.toLowerCase()) {
          throw new Error(`SHA-256 校验失败（${label}）`);
        }
        const attemptSeconds = Math.max(0.01, (Date.now() - attemptStartedAt) / 1000);
        if (
          !preferOfficialSource &&
          isBmclApiUrl(url) &&
          urlIndex < urls.length - 1 &&
          bytes >= 64 * 1024 &&
          attemptSeconds >= 1 &&
          bytes / attemptSeconds < 128 * 1024
        ) {
          preferOfficialSource = true;
          info('  BMCLAPI 速度过慢，本次运行其余游戏资源改用 Mojang 官方源。');
        }
        await replaceFile(part, dest);
        if (totalTimer) clearTimeout(totalTimer);
        if (speedTimer) clearInterval(speedTimer);
        return { bytes, sha1: gotSha1, sha256: gotSha256 };
      } catch (error) {
        if (totalTimer) clearTimeout(totalTimer);
        if (speedTimer) clearInterval(speedTimer);
        await fsp.rm(part, { force: true }).catch(() => {});
        lastError = abortReason === 'slow' ? new Error('下载速度过慢，切换下载源') : error;
        if (abortReason === 'slow') {
          if (isBmclApiUrl(url) && !preferOfficialSource) {
            preferOfficialSource = true;
            info('  BMCLAPI 速度过慢，本次运行其余游戏资源改用 Mojang 官方源。');
          }
          if (Number.isFinite(size) && size > 2 * 1024 * 1024) {
            info(`  ${label}：当前源速度过慢，改用下一个下载源`);
          }
          break;
        }
        const retryable = !(error instanceof HttpError) || error.retryable;
        if (!retryable || attempt === tries) break;
        await sleep(900 * attempt * attempt);
      }
    }
  }
  throw new Error(`下载失败：${label}：${errorText(lastError)}`);
}

async function ensureDownloaded(officialUrls, dest, options = {}) {
  if (await fileMatches(dest, options)) return false;
  const urls = officialUrls.flatMap((url) => (url.startsWith(BMCLAPI) ? [url] : mirrorUrls(url)));
  await downloadFile(preferSources(urls), dest, { ...options, label: options.label || path.basename(dest) });
  return true;
}

async function fetchVerified(urls, { sha1, sha256, size, label, timeoutMs = 30000 } = {}) {
  let lastError = null;
  for (const url of preferSources(urls)) {
    try {
      const data = await fetchBuffer(url, { timeoutMs });
      if (Number.isFinite(size) && data.length !== size) throw new Error('大小不符');
      if (sha1 && digestBuffer(data, 'sha1') !== sha1.toLowerCase()) throw new Error('SHA-1 校验失败');
      if (sha256 && digestBuffer(data, 'sha256') !== sha256.toLowerCase()) throw new Error('SHA-256 校验失败');
      return data;
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(`${label || '文件'}获取失败：${errorText(lastError)}`);
}

function ruleConditionMatches(rule) {
  if (!rule || typeof rule !== 'object') return false;
  if (rule.os) {
    if (rule.os.name && rule.os.name !== PLATFORM_OS) return false;
    if (rule.os.arch && rule.os.arch !== PLATFORM_ARCH) return false;
    if (rule.os.version) {
      try {
        if (!new RegExp(rule.os.version).test(os.release())) return false;
      } catch {
        return false;
      }
    }
  }
  if (rule.features) {
    for (const [feature, wanted] of Object.entries(rule.features)) {
      if (Boolean(wanted) !== false) return false; // no demo/quick-play features are enabled
    }
  }
  return true;
}

function rulesAllow(rules, fallback = true) {
  if (!Array.isArray(rules) || rules.length === 0) return fallback;
  let allowed = false;
  for (const rule of rules) {
    if (ruleConditionMatches(rule)) allowed = rule.action === 'allow';
  }
  return allowed;
}

function mavenRelative(coordinate) {
  let ext = 'jar';
  let value = String(coordinate);
  const at = value.indexOf('@');
  if (at >= 0) {
    ext = value.slice(at + 1);
    value = value.slice(0, at);
  }
  const parts = value.split(':');
  if (parts.length < 3) throw new Error(`无法解析 Maven 坐标：${coordinate}`);
  const [group, artifact, version, classifier] = parts;
  const file = `${artifact}-${version}${classifier ? `-${classifier}` : ''}.${ext}`;
  return `${group.replace(/\./g, '/')}/${artifact}/${version}/${file}`;
}

function libraryRelativePath(lib) {
  return lib?.downloads?.artifact?.path || mavenRelative(lib.name);
}

function libraryDownloadInfo(lib) {
  const artifact = lib?.downloads?.artifact;
  if (artifact?.url) {
    return {
      url: artifact.url,
      sha1: artifact.sha1,
      size: artifact.size,
      relativePath: artifact.path || mavenRelative(lib.name),
    };
  }
  if (!lib?.name) return null;
  const relativePath = mavenRelative(lib.name);
  const base = lib.url || `${FABRIC_MAVEN}/`;
  return {
    url: `${base.replace(/\/?$/, '/')}${relativePath}`,
    sha1: lib.sha1,
    size: lib.size,
    relativePath,
  };
}

function libraryAllowed(lib) {
  return rulesAllow(lib.rules, true);
}

function safeFileName(name) {
  if (
    typeof name !== 'string' ||
    !name ||
    name === '.' ||
    name === '..' ||
    name !== path.basename(name) ||
    name.includes('/') ||
    name.includes('\\') ||
    /[\u0000-\u001f]/.test(name)
  ) {
    throw new Error(`不安全的文件名：${String(name)}`);
  }
  return name;
}

async function installMinecraft() {
  step('Minecraft 26.2');
  const manifestUrls = [`${BMCLAPI}/mc/game/version_manifest_v2.json`, MOJANG_MANIFEST];
  let manifest = null;
  let manifestError = null;
  for (const url of manifestUrls) {
    try {
      const candidate = JSON.parse((await fetchBuffer(url, { timeoutMs: 45000 })).toString('utf8'));
      if (Array.isArray(candidate.versions) && candidate.versions.some((entry) => entry.id === MC_VERSION)) {
        manifest = candidate;
        break;
      }
      manifestError = new Error(`版本清单中没有 ${MC_VERSION}`);
    } catch (error) {
      manifestError = error;
    }
  }
  if (!manifest) throw new Error(`无法取得 Minecraft 版本清单：${errorText(manifestError)}`);
  const entry = manifest.versions.find((item) => item.id === MC_VERSION);
  info(`版本清单：${entry.id}（${entry.releaseTime || '未知日期'}）`);

  const versionData = await fetchVerified(mirrorUrls(entry.url), {
    sha1: entry.sha1,
    size: entry.size,
    label: `${MC_VERSION} 版本 JSON`,
  });
  const versionJson = JSON.parse(versionData.toString('utf8'));
  await writeFileAtomic(VERSION_JSON_PATH, versionData);

  await ensureDir(MODS_DIR);
  await ensureDir(LIBRARIES_DIR);

  const client = versionJson.downloads?.client;
  if (!client?.url) throw new Error('版本 JSON 缺少客户端下载信息');
  const clientAdded = await ensureDownloaded([client.url], VERSION_JAR_PATH, {
    sha1: client.sha1,
    size: client.size,
    label: 'Minecraft 客户端',
  });
  info(`客户端：${clientAdded ? '已下载' : '已存在'}（${formatBytes(client.size)}）`);

  const seenLibraries = new Set();
  const libraryTasks = [];
  for (const lib of versionJson.libraries || []) {
    if (!libraryAllowed(lib)) continue;
    const download = libraryDownloadInfo(lib);
    if (!download) continue;
    if (seenLibraries.has(download.relativePath)) continue;
    seenLibraries.add(download.relativePath);
    libraryTasks.push({
      ...download,
      dest: safeJoin(LIBRARIES_DIR, normalizeEntryPath(download.relativePath)),
      label: lib.name || download.relativePath,
    });
  }
  const libraryProgress = new Progress('下载依赖库', libraryTasks.length);
  let libraryDownloaded = 0;
  await runPool(libraryTasks, 8, async (task) => {
    const added = await ensureDownloaded([task.url], task.dest, {
      sha1: task.sha1,
      size: task.size,
      label: task.label,
    });
    if (added) libraryDownloaded += 1;
    libraryProgress.tick();
  });
  libraryProgress.finish();
  info(`依赖库：${libraryTasks.length - libraryDownloaded} 个已存在，${libraryDownloaded} 个已下载`);

  return versionJson;
}

async function installMinecraftAssets(versionJson) {
  const assetIndex = versionJson.assetIndex;
  if (!assetIndex?.url) throw new Error('版本 JSON 缺少资源索引');
  await ensureDir(ASSETS_DIR);
  const indexFile = path.join(ASSETS_DIR, 'indexes', `${assetIndex.id}.json`);
  const indexAdded = await ensureDownloaded([assetIndex.url], indexFile, {
    sha1: assetIndex.sha1,
    size: assetIndex.size,
    label: '资源索引',
  });
  info(`资源索引：${indexAdded ? '已下载' : '已存在'}（${assetIndex.id}）`);
  const indexJson = JSON.parse((await fsp.readFile(indexFile, 'utf8')).replace(/^\uFEFF/, ''));
  const objectsByHash = new Map();
  for (const object of Object.values(indexJson.objects || {})) {
    if (object?.hash && !objectsByHash.has(object.hash)) objectsByHash.set(object.hash, object);
  }
  const objectEntries = [...objectsByHash.values()];
  const assetProgress = new Progress('下载资源对象', objectEntries.length);
  let assetDownloaded = 0;
  await runPool(objectEntries, 16, async (object) => {
    const hash = object.hash;
    const officialUrl = `https://resources.download.minecraft.net/${hash.slice(0, 2)}/${hash}`;
    const dest = path.join(ASSETS_DIR, 'objects', hash.slice(0, 2), hash);
    const added = await ensureDownloaded([officialUrl], dest, {
      sha1: hash,
      size: object.size,
      label: `资源 ${hash.slice(0, 8)}`,
    });
    if (added) assetDownloaded += 1;
    assetProgress.tick();
  });
  assetProgress.finish();
  info(`资源对象：${objectEntries.length - assetDownloaded} 个已存在，${assetDownloaded} 个已下载`);
  return { total: objectEntries.length, downloaded: assetDownloaded };
}

function inspectMinecraftAssets(versionJson) {
  const assetIndex = versionJson?.assetIndex;
  if (!assetIndex) return { ready: true, total: 0, missing: 0, reason: null };
  const indexFile = path.join(ASSETS_DIR, 'indexes', `${assetIndex.id}.json`);
  if (!existsSync(indexFile)) return { ready: false, total: null, missing: null, reason: 'index' };
  let indexJson;
  try {
    indexJson = JSON.parse(fs.readFileSync(indexFile, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return { ready: false, total: null, missing: null, reason: 'index-invalid' };
  }
  const objectsByHash = new Map();
  for (const object of Object.values(indexJson.objects || {})) {
    if (object?.hash && !objectsByHash.has(object.hash)) objectsByHash.set(object.hash, object);
  }
  let missing = 0;
  for (const object of objectsByHash.values()) {
    const file = path.join(ASSETS_DIR, 'objects', object.hash.slice(0, 2), object.hash);
    try {
      const stat = fs.statSync(file);
      if (!stat.isFile() || (Number.isFinite(object.size) && stat.size !== object.size)) missing += 1;
    } catch {
      missing += 1;
    }
  }
  return { ready: missing === 0, total: objectsByHash.size, missing, reason: missing === 0 ? null : 'objects' };
}

async function installFabric() {
  step('Fabric Loader 与 Fabric API');
  const loaderUrls = [
    `${BMCLAPI}/fabric-meta/v2/versions/loader/${encodeURIComponent(MC_VERSION)}`,
    `${FABRIC_META}/v2/versions/loader/${encodeURIComponent(MC_VERSION)}`,
  ];
  let loaderList = null;
  let loaderError = null;
  for (const url of loaderUrls) {
    try {
      const candidate = JSON.parse((await fetchBuffer(url, { timeoutMs: 45000 })).toString('utf8'));
      if (Array.isArray(candidate) && candidate.length > 0) {
        loaderList = candidate;
        break;
      }
      loaderError = new Error('Fabric 返回了空的加载器列表');
    } catch (error) {
      loaderError = error;
    }
  }
  if (!loaderList) throw new Error(`无法取得 Fabric Loader 列表：${errorText(loaderError)}`);
  const loaderEntry = loaderList.find((item) => item.loader?.stable) || loaderList[0];
  const loaderVersion = loaderEntry?.loader?.version;
  if (!loaderVersion) throw new Error('Fabric Loader 列表缺少版本号');
  info(`Loader：${loaderVersion}`);

  const profileUrls = [
    `${BMCLAPI}/fabric-meta/v2/versions/loader/${encodeURIComponent(MC_VERSION)}/${encodeURIComponent(loaderVersion)}/profile/json`,
    `${FABRIC_META}/v2/versions/loader/${encodeURIComponent(MC_VERSION)}/${encodeURIComponent(loaderVersion)}/profile/json`,
  ];
  const profile = await fetchJsonAny(profileUrls, { timeoutMs: 45000 });
  if (!profile?.id || !profile?.mainClass) throw new Error('Fabric profile 不完整');
  const profileDir = path.join(VERSIONS_DIR, profile.id);
  const profileFile = path.join(profileDir, `${profile.id}.json`);

  const seen = new Set();
  const tasks = [];
  for (const lib of profile.libraries || []) {
    if (!libraryAllowed(lib)) continue;
    const download = libraryDownloadInfo(lib);
    if (!download) continue;
    if (seen.has(download.relativePath)) continue;
    seen.add(download.relativePath);
    tasks.push({
      ...download,
      dest: safeJoin(LIBRARIES_DIR, normalizeEntryPath(download.relativePath)),
      label: lib.name || download.relativePath,
    });
  }
  const progress = new Progress('下载 Fabric 依赖', tasks.length);
  await runPool(tasks, 8, async (task) => {
    await ensureDownloaded([task.url], task.dest, {
      sha1: task.sha1,
      size: task.size,
      label: task.label,
    });
    progress.tick();
  });
  progress.finish();

  await writeFileAtomic(profileFile, `${JSON.stringify(profile, null, 2)}\n`);
  await ensureDir(path.join(profileDir, 'natives'));
  for (const name of ['java', 'jna', 'lwjgl', 'netty']) {
    await ensureDir(path.join(profileDir, 'natives', name));
  }
  info(`Profile：${profile.id}`);
  return { loaderVersion, profile, profileId: profile.id, profileDir };
}

async function resolveFabricApi() {
  const metadataUrl = `${FABRIC_MAVEN}/net/fabricmc/fabric-api/fabric-api/maven-metadata.xml`;
  const xml = (await fetchBuffer(metadataUrl, { timeoutMs: 45000 })).toString('utf8');
  const versions = [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map((match) => match[1].trim());
  const stable = versions.filter((version) => /^\d+(?:\.\d+)+\+26\.2$/.test(version));
  stable.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const version = stable.at(-1);
  if (!version) throw new Error('Fabric Maven 没有找到适配 26.2 的 Fabric API 正式版');
  const fileName = `fabric-api-${version}.jar`;
  const url = `${FABRIC_MAVEN}/net/fabricmc/fabric-api/fabric-api/${version}/${fileName}`;
  let sha1 = null;
  try {
    const sidecar = (await fetchBuffer(`${url}.sha1`, { timeoutMs: 30000 })).toString('utf8');
    const match = sidecar.match(/[0-9a-f]{40}/i);
    if (match) sha1 = match[0].toLowerCase();
  } catch (error) {
    throw new Error(`无法获取 Fabric API 校验值：${errorText(error)}`);
  }
  return {
    key: 'fabric-api',
    id: 'fabric-api',
    label: 'Fabric API',
    release: version,
    filename: fileName,
    url,
    sources: [url],
    sha1,
    sha256: null,
    size: null,
  };
}

async function resolveGithubMod(spec) {
  const url = `${GITHUB_API}/repos/${spec.repo}/releases/latest`;
  let release;
  try {
    release = await fetchJsonAny([url], { github: true, timeoutMs: 45000 });
  } catch (error) {
    throw new Error(`${spec.label} 的最新 Release 获取失败：${errorText(error)}`);
  }
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const jars = assets.filter((asset) => typeof asset.name === 'string' && asset.name.toLowerCase().endsWith('.jar'));
  if (release.draft || release.prerelease) {
    throw new Error(`${spec.label} 的最新正式 Release 不存在（检查是否只发布了 draft/prerelease）`);
  }
  if (jars.length !== 1) {
    throw new Error(
      `${spec.label} 的 Release ${release.tag_name} 应只有一个 .jar，实际为：${assets.map((asset) => asset.name).join(', ') || '无'}`,
    );
  }
  const asset = jars[0];
  const filename = safeFileName(asset.name);
  const assetUrl = asset.browser_download_url;
  if (!assetUrl) throw new Error(`${spec.label} 的 Release 资产缺少下载地址`);
  let sha256 = null;
  if (typeof asset.digest === 'string' && asset.digest.toLowerCase().startsWith('sha256:')) {
    sha256 = asset.digest.slice('sha256:'.length).toLowerCase();
  }
  return {
    key: spec.key,
    id: spec.id,
    label: spec.label,
    release: release.tag_name || '',
    filename,
    url: assetUrl,
    sources: [assetUrl],
    sha1: null,
    sha256,
    size: Number.isFinite(asset.size) ? asset.size : null,
  };
}

async function resolveModSpecs() {
  const specs = [];
  for (const repo of MANAGED_REPOS) {
    const spec = await resolveGithubMod(repo);
    specs.push(spec);
    info(`最新 Release：${repo.label} ${spec.release}（${spec.filename}）`);
  }
  specs.push(await resolveFabricApi());
  specs.push({
    key: 'baritone',
    id: 'baritone',
    label: 'Baritone',
    release: 'v1.19.0',
    filename: 'baritone-api-fabric-1.19.0.jar',
    url: BARITONE_URL,
    sources: [BARITONE_URL],
    sha1: null,
    sha256: null,
    size: null,
  });
  return specs;
}

async function prepareMods(state) {
  step('模组');
  const specs = await resolveModSpecs();
  await ensureDir(TEMP_ROOT);
  const stageDir = await fsp.mkdtemp(path.join(TEMP_ROOT, 'mods-'));
  const oldMods = state.mods && typeof state.mods === 'object' ? state.mods : {};
  let downloaded = 0;

  try {
    for (const spec of specs) {
      const dest = path.join(MODS_DIR, spec.filename);
      const old = oldMods[spec.key];
      let unchanged = false;
      if (
        old &&
        old.filename === spec.filename &&
        old.url === spec.url &&
        old.sha256 &&
        (!spec.sha256 || old.sha256 === spec.sha256) &&
        (await fileMatches(dest, { sha256: old.sha256 }))
      ) {
        unchanged = true;
        spec.actualSha256 = old.sha256;
        spec.actualSize = old.size ?? (await fsp.stat(dest)).size;
      }
      if (unchanged) {
        info(`保持 ${spec.label} ${spec.release}`);
        continue;
      }

      const stagedPath = path.join(stageDir, spec.filename);
      info(`下载 ${spec.label} ${spec.release} …`);
      try {
        const result = await downloadFile(spec.sources, stagedPath, {
          sha1: spec.sha1,
          sha256: spec.sha256,
          size: spec.size,
          timeoutMs: 900000,
          tries: 3,
          label: spec.filename,
        });
        const header = Buffer.alloc(4);
        const handle = await fsp.open(stagedPath, 'r');
        try {
          await handle.read(header, 0, 4, 0);
        } finally {
          await handle.close();
        }
        if (header.readUInt32LE(0) !== 0x04034b50) {
          throw new Error('下载内容不是有效的 jar 文件');
        }
        spec.stagedPath = stagedPath;
        spec.actualSha256 = result.sha256;
        spec.actualSize = result.bytes;
        downloaded += 1;
      } catch (error) {
        throw new Error(`${spec.label} 下载失败：${errorText(error)}`);
      }
    }
  } catch (error) {
    await fsp.rm(stageDir, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
  info(downloaded === 0 ? '所有受管模组已是最新。' : `已暂存 ${downloaded} 个新模组文件。`);
  return { specs, stageDir };
}

async function applyMods(state, prepared) {
  const { specs, stageDir } = prepared;
  const desiredNames = new Set(specs.map((spec) => spec.filename));
  const oldMods = state.mods && typeof state.mods === 'object' ? state.mods : {};
  const removeNames = new Set();
  for (const old of Object.values(oldMods)) {
    if (old?.filename && !desiredNames.has(old.filename)) removeNames.add(old.filename);
  }

  // If the state file was lost, recognise managed jars by their Fabric mod id.
  let jarEntries = [];
  try {
    jarEntries = await fsp.readdir(MODS_DIR, { withFileTypes: true });
  } catch {
    await ensureDir(MODS_DIR);
  }
  for (const entry of jarEntries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.jar')) continue;
    if (desiredNames.has(entry.name) || removeNames.has(entry.name)) continue;
    try {
      const id = await readJarModId(path.join(MODS_DIR, entry.name));
      if (id && MANAGED_MOD_IDS.has(id)) removeNames.add(entry.name);
    } catch (error) {
      if (process.env.MINEAGENT_DEPLOY_DEBUG) warn(` 跳过无法识别的 jar ${entry.name}：${errorText(error)}`);
    }
  }

  for (const name of removeNames) {
    safeFileName(name);
    const file = path.join(MODS_DIR, name);
    await fsp.rm(file, { force: true });
    info(`移除旧模组：${name}`);
  }

  for (const spec of specs) {
    if (spec.stagedPath) {
      const dest = path.join(MODS_DIR, spec.filename);
      await replaceFile(spec.stagedPath, dest);
      info(`安装 ${spec.label} ${spec.release}`);
    }
  }

  const installed = {};
  for (const spec of specs) {
    const dest = path.join(MODS_DIR, spec.filename);
    if (!spec.actualSha256 || !(await fileMatches(dest, { sha256: spec.actualSha256 }))) {
      throw new Error(`安装后校验失败：${spec.filename}`);
    }
    installed[spec.key] = {
      release: spec.release,
      filename: spec.filename,
      url: spec.url,
      sha256: spec.actualSha256,
      size: spec.actualSize ?? null,
    };
  }
  await fsp.rm(stageDir, { recursive: true, force: true }).catch(() => {});
  return installed;
}

async function resolveAgentSourceCommit() {
  const info = await fetchJsonAny(
    [`${GITHUB_API}/repos/${AGENT_SOURCE_REPO}/commits/${AGENT_SOURCE_BRANCH}`],
    { github: true, timeoutMs: 60000, tries: 3 },
  );
  const sha = typeof info?.sha === 'string' ? info.sha.toLowerCase() : '';
  if (!/^[0-9a-f]{40}$/.test(sha)) {
    throw new Error('无法解析 standalone-mc-connect 的 Git 提交哈希');
  }
  return sha;
}

async function installAgentSource(state) {
  step('standalone-mc-connect 源码');
  await ensureDir(TEMP_ROOT);
  const archive = path.join(TEMP_ROOT, `standalone-${randomToken()}.zip`);
  let stageDir = null;
  try {
    const commit = await resolveAgentSourceCommit();
    const sourceZipUrl = `https://github.com/${AGENT_SOURCE_REPO}/archive/${commit}.zip`;
    const result = await downloadFile([sourceZipUrl], archive, {
      timeoutMs: 600000,
      tries: 3,
      label: 'standalone-mc-connect 源码包',
    });
    const sourceSha256 = result.sha256;
    const alreadyCurrent =
      state.source?.sha256 === sourceSha256 &&
      (await isDirectory(AGENT_DIR)) &&
      (await exists(path.join(AGENT_DIR, 'src', 'server', 'main.js')));
    if (alreadyCurrent) {
      info('源码已是最新，保持现有 mc-connect/。');
      return { commit, sha256: sourceSha256, changed: false };
    }

    const zipData = await fsp.readFile(archive);
    stageDir = await fsp.mkdtemp(path.join(TEMP_ROOT, 'source-'));
    const extractDir = path.join(stageDir, 'unpacked');
    await extractZip(zipData, extractDir);
    const children = await fsp.readdir(extractDir, { withFileTypes: true });
    const topDirs = children.filter((child) => child.isDirectory());
    if (topDirs.length !== 1) throw new Error('GitHub 源码包的目录结构不符合预期');
    const top = path.join(extractDir, topDirs[0].name);
    if (
      !(await exists(path.join(top, 'package.json'))) ||
      !(await exists(path.join(top, 'src', 'server', 'main.js')))
    ) {
      throw new Error('源码包不包含 standalone-mc-connect 的入口文件');
    }

    const backup = path.join(TEMP_ROOT, `mc-connect-old-${randomToken()}`);
    let movedOld = false;
    if (await isDirectory(AGENT_DIR)) {
      await fsp.rename(AGENT_DIR, backup);
      movedOld = true;
    }
    try {
      await fsp.rename(top, AGENT_DIR);
    } catch (error) {
      if (movedOld) await fsp.rename(backup, AGENT_DIR).catch(() => {});
      throw error;
    }
    if (movedOld) await fsp.rm(backup, { recursive: true, force: true });
    info('源码已更新到 mc-connect/（压缩包已删除）。');
    return { commit, sha256: sourceSha256, changed: true };
  } finally {
    await fsp.rm(archive, { force: true }).catch(() => {});
    if (stageDir) await fsp.rm(stageDir, { recursive: true, force: true }).catch(() => {});
  }
}

function pathCandidates(names) {
  const dirs = (process.env.PATH || '').split(PATH_SEP).filter(Boolean);
  const found = [];
  for (const name of names) {
    for (const dir of dirs) {
      const candidates = IS_WINDOWS && !name.toLowerCase().endsWith('.exe')
        ? [`${name}.exe`, name]
        : [name];
      for (const candidate of candidates) {
        const full = path.join(dir, candidate);
        try {
          const stat = fs.statSync(full);
          if (!stat.isFile()) continue;
          fs.accessSync(full, IS_WINDOWS ? fs.constants.F_OK : fs.constants.X_OK);
          if (!found.includes(full)) found.push(full);
        } catch {
          /* keep looking */
        }
      }
    }
  }
  return found;
}

function readLuaVersion(exe) {
  try {
    const result = spawnSync(exe, ['-v'], {
      encoding: 'utf8',
      timeout: 8000,
      windowsHide: true,
    });
    const output = `${result.stdout || ''}${result.stderr || ''}`;
    const match = output.match(/\bLua\s+(\d+\.\d+)(?:\.\d+)?/i);
    if (!match) return null;
    return { majorMinor: match[1], version: match[0].replace(/^Lua\s+/i, ''), output: output.trim() };
  } catch {
    return null;
  }
}

function bundledLuaPath() {
  return path.join(LUA_DIR, IS_WINDOWS ? 'lua.exe' : 'lua');
}

function resolveLua({ quiet = false } = {}) {
  const forceLocal = Boolean(process.env.MINEAGENT_FORCE_LOCAL_RUNTIMES);
  const explicit = process.env.MINEAGENT_MC_LUA;
  if (!forceLocal && explicit) {
    const version = readLuaVersion(explicit);
    if (version && LUA_ACCEPTED.has(version.majorMinor)) {
      return { ...version, exe: explicit, source: 'MINEAGENT_MC_LUA' };
    }
    if (!quiet) warn(`忽略不可用的 MINEAGENT_MC_LUA=${explicit}`);
  }

  const local = bundledLuaPath();
  if (existsSync(local)) {
    const version = readLuaVersion(local);
    if (version && LUA_ACCEPTED.has(version.majorMinor)) {
      return { ...version, exe: local, source: '项目内 runtime/lua' };
    }
  }

  if (!forceLocal) {
    for (const exe of pathCandidates(['lua', 'lua54', 'lua5.4', 'lua51', 'lua5.1', 'lua55', 'lua5.5'])) {
      const version = readLuaVersion(exe);
      if (version && LUA_ACCEPTED.has(version.majorMinor)) {
        return { ...version, exe, source: '系统 Lua' };
      }
    }
  }
  return null;
}

const LUA_LICENSE_TEXT = `Lua 5.4.8
https://www.lua.org/

Copyright (C) 1994-2025 Lua.org, PUC-Rio.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

Binary source: https://github.com/dyne/luabinaries (release 54f813a).
`;

async function installLua() {
  step('Lua 解释器');
  const key = `${process.platform}-${process.arch}`;
  const download = LUA_DOWNLOADS[key];
  if (!download) {
    throw new Error(`系统没有可用的 Lua 5.1/5.4/5.5，且 ${key} 没有可下载的预编译 Lua`);
  }
  info(`未找到兼容的 Lua，下载 Lua 5.4.8（${key}）…`);
  await ensureDir(TEMP_ROOT);
  const stageDir = await fsp.mkdtemp(path.join(TEMP_ROOT, 'lua-'));
  let moved = false;
  try {
    for (const file of download.files) {
      const staged = path.join(stageDir, file.dest);
      await downloadFile(
        [`${LUA_RELEASE_BASE}/${encodeURIComponent(file.asset)}`],
        staged,
        {
          sha256: file.sha256,
          label: `Lua ${file.asset}`,
          timeoutMs: 300000,
          tries: 3,
        },
      );
      if (!IS_WINDOWS && file.dest === 'lua') await fsp.chmod(staged, 0o755);
    }
    await fsp.writeFile(path.join(stageDir, 'LICENSE-LUA.txt'), LUA_LICENSE_TEXT);
    if (await exists(LUA_DIR)) await fsp.rm(LUA_DIR, { recursive: true, force: true });
    await ensureDir(RUNTIME_DIR);
    await fsp.rename(stageDir, LUA_DIR);
    moved = true;
    const interpreted = readLuaVersion(bundledLuaPath());
    if (!interpreted) throw new Error('下载的 Lua 无法运行');
    return { ...interpreted, exe: bundledLuaPath(), source: '项目内 runtime/lua' };
  } finally {
    if (!moved) await fsp.rm(stageDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function ensureLua() {
  const found = resolveLua();
  if (found) {
    info(`Lua：${found.version}（${found.source}）`);
    return found;
  }
  const installed = await installLua();
  info(`Lua：${installed.version}（${installed.source}）`);
  return installed;
}

function parseJavaMajor(output) {
  const match = output.match(/version "([^"]+)"/i);
  if (!match) return 0;
  const parts = match[1].split(/[._+-]/);
  let major = Number.parseInt(parts[0], 10);
  if (major === 1 && parts[1]) major = Number.parseInt(parts[1], 10);
  return Number.isFinite(major) ? major : 0;
}

function readJavaVersion(exe) {
  try {
    const result = spawnSync(exe, ['-XX:-UsePerfData', '-version'], {
      encoding: 'utf8',
      timeout: 15000,
      windowsHide: true,
    });
    const output = `${result.stdout || ''}${result.stderr || ''}`;
    const major = parseJavaMajor(output);
    if (!major) return null;
    const match = output.match(/version "([^"]+)"/i);
    return { major, version: match ? match[1] : String(major), output: output.trim() };
  } catch {
    return null;
  }
}

function javaExecutableIn(dir) {
  return path.join(dir, 'bin', IS_WINDOWS ? 'java.exe' : 'java');
}

function bundledJavaPath() {
  return javaExecutableIn(JAVA_DIR);
}

function resolveJava(requiredMajor) {
  const forceLocal = Boolean(process.env.MINEAGENT_FORCE_LOCAL_RUNTIMES);
  const candidates = [];
  const add = (exe, source) => {
    if (!exe) return;
    const normalized = path.resolve(exe);
    if (!candidates.some((item) => item.exe.toLowerCase() === normalized.toLowerCase())) {
      candidates.push({ exe: normalized, source });
    }
  };
  add(bundledJavaPath(), '项目内 runtime/jre-25');
  if (!forceLocal) {
    if (process.env.JAVA_HOME) add(javaExecutableIn(process.env.JAVA_HOME), 'JAVA_HOME');
    for (const exe of pathCandidates(['java'])) add(exe, 'PATH');
  }

  for (const candidate of candidates) {
    if (!existsSync(candidate.exe)) continue;
    const version = readJavaVersion(candidate.exe);
    if (version && version.major >= requiredMajor) {
      return { ...version, exe: candidate.exe, source: candidate.source };
    }
  }
  return null;
}

function mojangJavaPlatform() {
  if (process.platform === 'win32') {
    if (process.arch === 'x64') return 'windows-x64';
    if (process.arch === 'arm64') return 'windows-arm64';
    if (process.arch === 'ia32') return 'windows-x86';
    return null;
  }
  if (process.platform === 'darwin') {
    if (process.arch === 'x64') return 'mac-os';
    if (process.arch === 'arm64') return 'mac-os-arm64';
    return null;
  }
  if (process.platform === 'linux') return process.arch === 'x64' ? 'linux' : null;
  return null;
}

async function installJava(javaVersion) {
  step('Java 25 运行时');
  const requiredMajor = Number(javaVersion?.majorVersion) || 25;
  const component = javaVersion?.component;
  if (!component) throw new Error('版本 JSON 没有声明 Java 运行时组件');
  const platformKey = mojangJavaPlatform();
  if (!platformKey) {
    throw new Error(`Mojang 没有为 ${process.platform}/${process.arch} 提供 Java ${requiredMajor} 运行时`);
  }

  const all = await fetchJsonAny(mirrorUrls(JAVA_ALL), { timeoutMs: 60000 });
  const platformInfo = all?.[platformKey];
  const entries = platformInfo?.[component];
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error(`Mojang 的 Java 运行时列表中没有 ${component}（${platformKey}）`);
  }
  const runtimeEntry = entries.find((item) => item?.manifest?.url) || entries[0];
  const manifestInfo = runtimeEntry?.manifest;
  if (!manifestInfo?.url) throw new Error('Java 运行时条目缺少清单地址');
  info(`运行时：${component} ${runtimeEntry.version?.name || ''}（${platformKey}）`);

  const manifestData = await fetchVerified(mirrorUrls(manifestInfo.url), {
    sha1: manifestInfo.sha1,
    size: manifestInfo.size,
    label: 'Java 运行时清单',
  });
  const runtime = JSON.parse(manifestData.toString('utf8'));
  const allFiles = Object.entries(runtime.files || {});
  if (allFiles.length === 0) throw new Error('Java 运行时清单为空');

  await ensureDir(TEMP_ROOT);
  const stageDir = await fsp.mkdtemp(path.join(TEMP_ROOT, 'java-'));
  let renamed = false;
  try {
    const fileTasks = [];
    const links = [];
    for (const [name, entry] of allFiles) {
      const parts = normalizeEntryPath(name);
      const dest = safeJoin(stageDir, parts);
      if (entry.type === 'directory') {
        await ensureDir(dest);
      } else if (entry.type === 'file') {
        const raw = entry.downloads?.raw;
        if (!raw?.url) throw new Error(`Java 运行时文件缺少下载地址：${name}`);
        fileTasks.push({ name, dest, raw, executable: Boolean(entry.executable) });
      } else if (entry.type === 'link') {
        links.push({ name, dest, target: entry.target });
      }
    }

    if (links.length > 0 && process.platform === 'win32') {
      throw new Error('该平台的 Java 运行时包含符号链接，当前不支持在 Windows 上创建');
    }

    const progress = new Progress('下载 Java 运行时', fileTasks.length);
    await runPool(fileTasks, 8, async (task) => {
      await ensureDownloaded([task.raw.url], task.dest, {
        sha1: task.raw.sha1,
        size: task.raw.size,
        label: `Java ${task.name}`,
      });
      await fsp.chmod(task.dest, task.executable ? 0o755 : 0o644).catch(() => {});
      progress.tick();
    });
    progress.finish();

    for (const link of links) {
      if (!link.target || path.isAbsolute(link.target)) {
        throw new Error(`非法 Java 运行时链接目标：${link.name}`);
      }
      const target = path.resolve(path.dirname(link.dest), link.target);
      if (!isInside(stageDir, target)) throw new Error(`Java 运行时链接越界：${link.name}`);
      await ensureDir(path.dirname(link.dest));
      await fsp.rm(link.dest, { force: true }).catch(() => {});
      await fsp.symlink(link.target, link.dest);
    }

    const stagedJava = javaExecutableIn(stageDir);
    const stagedVersion = readJavaVersion(stagedJava);
    if (!stagedVersion || stagedVersion.major < requiredMajor) {
      throw new Error('部署后的 Java 运行时无法通过版本检查');
    }
    if (await exists(JAVA_DIR)) await fsp.rm(JAVA_DIR, { recursive: true, force: true });
    await ensureDir(RUNTIME_DIR);
    await fsp.rename(stageDir, JAVA_DIR);
    renamed = true;
    info(`已部署 Java ${stagedVersion.version} 到 runtime/jre-25。`);
    return { ...stagedVersion, exe: bundledJavaPath(), source: '项目内 runtime/jre-25' };
  } finally {
    if (!renamed) await fsp.rm(stageDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function ensureJava(javaVersion) {
  const requiredMajor = Number(javaVersion?.majorVersion) || 25;
  const found = resolveJava(requiredMajor);
  if (found) {
    info(`Java：${found.version}（${found.source}）`);
    return found;
  }
  info(`系统没有 Java ${requiredMajor}，准备从 BMCLAPI 下载 Mojang 运行时…`);
  return await installJava(javaVersion);
}

function defaultState() {
  return { schemaVersion: 1, mods: {} };
}

async function loadState() {
  try {
    const parsed = JSON.parse(await fsp.readFile(STATE_FILE, 'utf8'));
    if (!parsed || typeof parsed !== 'object') throw new Error('不是对象');
    if (!parsed.mods || typeof parsed.mods !== 'object') parsed.mods = {};
    return parsed;
  } catch (error) {
    if (error.code !== 'ENOENT') warn(`部署状态文件不可用，将重新识别受管模组：${errorText(error)}`);
    return defaultState();
  }
}

async function saveState(state) {
  await writeFileAtomic(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
}

async function readJson(file) {
  return JSON.parse((await fsp.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
}

function platformScriptSuffix() {
  if (IS_WINDOWS) return 'cmd';
  if (process.platform === 'darwin') return 'command';
  return 'sh';
}

function assetScriptName() {
  return `update-assets.${platformScriptSuffix()}`;
}

function platformBootstrapName() {
  if (IS_WINDOWS) return 'windows-deploy.cmd';
  if (process.platform === 'darwin') return 'macos-deploy.command';
  return 'linux-deploy.sh';
}

function unixStartScript(args, bootstrap) {
  return [
    '#!/bin/sh',
    'set -eu',
    'SCRIPT_DIR=$(CDPATH= cd "$(dirname "$0")" && pwd)',
    `exec "$SCRIPT_DIR/${bootstrap}" ${args}`,
    '',
  ].join('\n');
}

function windowsStartScript(args) {
  return [
    '@echo off',
    'setlocal',
    'cd /d "%~dp0"',
    `call "%~dp0windows-deploy.cmd" ${args}`,
    'if errorlevel 1 pause',
    '',
  ].join('\r\n');
}

async function writeStartScripts() {
  const suffix = platformScriptSuffix();
  const bootstrap = platformBootstrapName();
  const scripts = {
    minecraft: { name: `start-minecraft.${suffix}`, args: '--play' },
    agent: { name: `start-mc-connect.${suffix}`, args: '--agent' },
    assets: { name: `update-assets.${suffix}`, args: '--assets' },
  };
  for (const script of Object.values(scripts)) {
    const content = IS_WINDOWS
      ? windowsStartScript(script.args)
      : unixStartScript(script.args, bootstrap);
    const file = path.join(ROOT, script.name);
    await writeFileAtomic(file, content);
    if (!IS_WINDOWS) await fsp.chmod(file, 0o755);
  }
  return {
    minecraft: scripts.minecraft.name,
    agent: scripts.agent.name,
    assets: scripts.assets.name,
  };
}

function resolveArguments(owner, kind) {
  const raw = owner?.arguments?.[kind];
  if (!Array.isArray(raw)) return [];
  const result = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      result.push(item);
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const allowed = Array.isArray(item.rules) ? rulesAllow(item.rules, false) : true;
    if (!allowed) continue;
    if (typeof item.value === 'string') result.push(item.value);
    else if (Array.isArray(item.value)) {
      for (const value of item.value) {
        if (typeof value === 'string') result.push(value);
      }
    }
  }
  return result;
}

function substituteArgument(value, placeholders) {
  return value.replace(/\$\{([^}]+)\}/g, (_match, key) => {
    if (!(key in placeholders)) throw new Error(`未知的启动参数占位符：\${${key}}`);
    return String(placeholders[key]);
  });
}

function buildClasspath(versionJson, fabricProfile) {
  const entries = [];
  const seen = new Set();
  const addLibrary = (lib) => {
    if (!libraryAllowed(lib)) return;
    const infoForLib = libraryDownloadInfo(lib);
    if (!infoForLib) return;
    const absolute = safeJoin(LIBRARIES_DIR, normalizeEntryPath(infoForLib.relativePath));
    if (seen.has(absolute)) return;
    if (!existsSync(absolute)) {
      throw new Error(`缺少依赖库：${infoForLib.relativePath}，请重新运行 ${platformBootstrapName()}`);
    }
    seen.add(absolute);
    entries.push(path.relative(MC_DIR, absolute));
  };
  for (const lib of versionJson.libraries || []) addLibrary(lib);
  for (const lib of fabricProfile.libraries || []) addLibrary(lib);

  if (!existsSync(VERSION_JAR_PATH)) {
    throw new Error(`缺少 Minecraft 客户端：${VERSION_JAR_PATH}，请重新运行 ${platformBootstrapName()}`);
  }
  if (!seen.has(VERSION_JAR_PATH)) entries.push(path.relative(MC_DIR, VERSION_JAR_PATH));
  return entries.join(PATH_SEP);
}

function configuredMemory() {
  const memory = process.env.MINECRAFT_MEMORY || '2G';
  if (!/^\d+(?:\.\d+)?[kKmMgG]?$/.test(memory)) {
    throw new Error(`MINECRAFT_MEMORY 不是合法的 JVM 内存值：${memory}`);
  }
  return memory;
}

async function runChild(command, args, options) {
  return await new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(command, args, { ...options, stdio: 'inherit' });
    } catch (error) {
      reject(error);
      return;
    }
    const forward = (signal) => {
      try {
        child.kill(signal);
      } catch {
        /* child may already be gone */
      }
    };
    const onInt = () => forward('SIGINT');
    const onTerm = () => forward('SIGTERM');
    process.on('SIGINT', onInt);
    process.on('SIGTERM', onTerm);
    const cleanup = () => {
      process.removeListener('SIGINT', onInt);
      process.removeListener('SIGTERM', onTerm);
    };
    child.once('error', (error) => {
      cleanup();
      reject(error);
    });
    child.once('exit', (code, signal) => {
      cleanup();
      resolve({ code, signal });
    });
  });
}

function setChildExitCode(result) {
  if (typeof result.code === 'number') {
    process.exitCode = result.code;
    return;
  }
  if (result.signal) {
    const number = os.constants.signals[result.signal] || 1;
    process.exitCode = 128 + number;
  }
}

async function playMinecraft() {
  const state = await loadState();
  const profileId = state?.minecraft?.fabricProfile;
  if (!profileId) throw new Error(`尚未部署 Minecraft/Fabric，请先运行 ${platformBootstrapName()}`);
  const versionFile = VERSION_JSON_PATH;
  const profileDir = path.join(VERSIONS_DIR, profileId);
  const profileFile = path.join(profileDir, `${profileId}.json`);
  if (!existsSync(versionFile) || !existsSync(profileFile) || !existsSync(VERSION_JAR_PATH)) {
    throw new Error(`Minecraft 部署不完整，请重新运行 ${platformBootstrapName()}`);
  }
  const versionJson = await readJson(versionFile);
  const fabricProfile = await readJson(profileFile);
  const assets = inspectMinecraftAssets(versionJson);
  if (!assets.ready) {
    const detail = assets.reason === 'objects'
      ? `缺少 ${assets.missing} 个资源文件`
      : '资源索引不存在或损坏';
    warn(`提示：Minecraft 游戏素材（assets）尚未补全（${detail}）。游戏仍可启动，但会缺少声音和非英文语言文件；需要时请运行 ${assetScriptName()}。`);
  }
  const requiredJava = Number(versionJson.javaVersion?.majorVersion) || 25;
  const java = resolveJava(requiredJava);
  if (!java) {
    throw new Error(`没有找到 Java ${requiredJava}，请重新运行 ${platformBootstrapName()} 自动准备 Java`);
  }

  const nativesDir = path.join(profileDir, 'natives');
  await ensureDir(nativesDir);
  for (const name of ['java', 'jna', 'lwjgl', 'netty']) {
    await ensureDir(path.join(nativesDir, name));
  }
  const javaTmp = path.join(TEMP_ROOT, 'minecraft');
  const javaUserHome = path.join(DATA_DIR, 'minecraft-home');
  const javaPrefs = path.join(javaUserHome, '.java', '.userPrefs');
  await ensureDir(javaTmp);
  await ensureDir(javaUserHome);
  await ensureDir(javaPrefs);

  const classpath = buildClasspath(versionJson, fabricProfile);
  const memory = configuredMemory();
  const placeholders = {
    auth_player_name: PLAYER_NAME,
    auth_uuid: PLAYER_UUID,
    auth_access_token: '0',
    auth_session: '0',
    clientid: '0',
    auth_xuid: '0',
    user_type: 'legacy',
    user_properties: '{}',
    version_name: profileId,
    version_type: fabricProfile.type || versionJson.type || 'release',
    game_directory: MC_DIR,
    assets_root: ASSETS_DIR,
    assets_index_name: versionJson.assetIndex?.id || '',
    game_assets: ASSETS_DIR,
    natives_directory: nativesDir,
    library_directory: LIBRARIES_DIR,
    classpath,
    classpath_separator: PATH_SEP,
    launcher_name: 'MineAgentEasyDeploy',
    launcher_version: '1.0.0',
    resolution_width: '854',
    resolution_height: '480',
    quickPlayPath: '',
    quickPlaySingleplayer: '',
    quickPlayMultiplayer: '',
    quickPlayRealms: '',
    profile_name: PLAYER_NAME,
  };

  const ownJvm = [
    `-Xmx${memory}`,
    `-Djava.io.tmpdir=${javaTmp}`,
    `-Duser.home=${javaUserHome}`,
    `-Djava.util.prefs.userRoot=${javaPrefs}`,
    '-XX:-UsePerfData',
  ];
  const jvmArgs = [
    ...ownJvm,
    ...resolveArguments(versionJson, 'jvm'),
    ...resolveArguments(fabricProfile, 'jvm'),
  ].map((arg) => substituteArgument(arg, placeholders));
  const gameArgs = [
    ...resolveArguments(versionJson, 'game'),
    ...resolveArguments(fabricProfile, 'game'),
  ].map((arg) => substituteArgument(arg, placeholders));
  const mainClass = fabricProfile.mainClass || versionJson.mainClass;
  if (!mainClass) throw new Error('Fabric profile 缺少主类');

  const args = [...jvmArgs, mainClass, ...gameArgs];
  const env = { ...process.env, TMPDIR: javaTmp, TEMP: javaTmp, TMP: javaTmp };
  info(`启动 Minecraft ${MC_VERSION}（Fabric ${state.minecraft.fabricLoader || '?'}）…`);
  if (process.env.MINEAGENT_DEPLOY_DEBUG) info(`Java：${java.exe}\n参数：${args.join(' ')}`);
  const result = await runChild(java.exe, args, { cwd: MC_DIR, env });
  setChildExitCode(result);
}

async function startAgent() {
  const entry = path.join(AGENT_DIR, 'src', 'server', 'main.js');
  if (!existsSync(entry)) {
    throw new Error(`mc-connect 源码不存在，请先运行 ${platformBootstrapName()}`);
  }
  const lua = resolveLua();
  if (!lua) {
    throw new Error(`没有可用的 Lua 5.1/5.4/5.5，请先运行 ${platformBootstrapName()} 自动准备`);
  }
  await ensureDir(DATA_DIR);
  const agentTmp = path.join(TEMP_ROOT, 'agent');
  await ensureDir(agentTmp);
  const env = {
    ...process.env,
    MINEAGENT_MC_DATA_DIR: DATA_DIR,
    MINEAGENT_MC_LUA: lua.exe,
    TMPDIR: agentTmp,
    TEMP: agentTmp,
    TMP: agentTmp,
  };
  info('启动 MineAgent Agent：http://127.0.0.1:3423');
  info(`数据目录：${DATA_DIR}`);
  info(`Lua：${lua.exe}`);
  const result = await runChild(process.execPath, [entry], { cwd: AGENT_DIR, env });
  setChildExitCode(result);
}

async function updateAssets() {
  if (!existsSync(VERSION_JSON_PATH)) {
    throw new Error(`尚未部署 Minecraft，请先运行 ${platformBootstrapName()}`);
  }
  step('Minecraft 游戏素材（assets）');
  const versionJson = await readJson(VERSION_JSON_PATH);
  const result = await installMinecraftAssets(versionJson);
  const check = inspectMinecraftAssets(versionJson);
  if (!check.ready) {
    throw new Error(`资源补全后仍有 ${check.missing ?? '若干'} 个文件缺失，请重试`);
  }
  info(`游戏素材补全完成（共 ${result.total} 个对象）。现在可以启动 Minecraft。`);
}

async function deploy() {
  const bootstrap = platformBootstrapName();
  if (!existsSync(path.join(ROOT, bootstrap))) {
    throw new Error(`缺少当前平台的部署脚本 ${bootstrap}，请将它和 deploy.js 放在同一目录后重试`);
  }
  await ensureDir(MC_DIR);
  await ensureDir(TEMP_ROOT);
  await ensureDir(DATA_DIR);
  const state = await loadState();
  const versionJson = await installMinecraft();
  const fabric = await installFabric();
  const prepared = await prepareMods(state);
  try {
    const lua = await ensureLua();
    const java = await ensureJava(versionJson.javaVersion);
    const source = await installAgentSource(state);
    const mods = await applyMods(state, prepared);
    const fabricApi = prepared.specs.find((spec) => spec.key === 'fabric-api')?.release || null;
    const newState = {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      minecraft: {
        version: MC_VERSION,
        fabricLoader: fabric.loaderVersion,
        fabricProfile: fabric.profileId,
        fabricApi,
      },
      source,
      mods,
      lua: { version: lua.version, source: lua.source },
      java: { major: java.major, version: java.version, source: java.source },
    };
    const scripts = await writeStartScripts();
    await saveState(newState);
    const assets = inspectMinecraftAssets(versionJson);

    step('部署完成');
    info(`Minecraft：${MC_DIR}`);
    info(`Agent 源码：${AGENT_DIR}`);
    info(`Agent 源码提交：${source.commit}`);
    info(`Node.js：${process.version}（${process.execPath}）`);
    info(`Java：${java.version}（${java.source}）`);
    info(`Lua：${lua.version}（${lua.source}）`);
    info(`Minecraft 启动脚本：${scripts.minecraft}`);
    info(`Agent 启动脚本：${scripts.agent}`);
    info(`游戏素材补全/更新脚本：${scripts.assets}`);
    if (assets.ready) {
      info(`Minecraft 游戏素材：已完整（${assets.total} 个对象）。`);
    } else {
      const detail = assets.reason === 'objects' ? `缺少 ${assets.missing} 个文件` : '资源索引尚未下载';
      info(`Minecraft 游戏素材：部署时已跳过（${detail}）。不影响启动，但只有英文且没有声音；需要时运行 ${scripts.assets} 补全/更新。`);
    }
    info('启动顺序：Minecraft → 进入世界 → Agent。');
    info(`模组在每次部署时更新为各仓库最新正式 Release；补发新 Release 后重新运行 ${bootstrap} 即可。`);
  } finally {
    await fsp.rm(prepared.stageDir, { recursive: true, force: true }).catch(() => {});
  }
}

function printHelp() {
  console.log(`MineAgent 26.2 一键部署器

推荐入口（自动处理 Node.js）：
  windows-deploy.cmd        Windows
  macos-deploy.command      macOS
  linux-deploy.sh           Linux

这些脚本接受以下参数，并原样传给 deploy.js：
  （无参数）                部署或更新（跳过 .minecraft/assets）
  --assets                  补全或更新 .minecraft/assets
  --play                    启动已部署的 Minecraft
  --agent                   启动 standalone-mc-connect
  --help                    显示本帮助

Node.js 选择规则：
  优先使用项目内 runtime/node-24 的 Node.js；
  没有时使用系统 PATH 中的 Node.js（版本需 >= 20）；
  都没有时自动下载 Node.js 24 到 runtime/node-24。
  部署、启动 Minecraft、启动 Agent 和更新 assets 都使用同一个 Node.js。

手动入口（需要已安装 Node.js >= 20）：
  node deploy.js [--assets|--play|--agent|--help]

所有文件都保存在本脚本所在目录及其子目录：
  mc-connect/                 standalone-mc-connect 源码
  .minecraft/                 Minecraft 游戏目录（mods、saves、logs 等）
  runtime/node-24/            自动准备的 Node.js 24
  runtime/jre-25/             自动准备的 Java 25
  runtime/lua/                自动准备的 Lua
  data/mc-connect/            Agent 数据、设置和会话
  temp/                       Agent、Minecraft 的临时文件
  .mineagent-state.json       部署状态

环境变量：
  MINECRAFT_MEMORY            Minecraft 内存，默认 2G
  GITHUB_TOKEN                提高 GitHub API 限额（不写入磁盘）
  MINEAGENT_MC_LUA            手动指定 Lua 可执行文件
  JAVA_HOME                   手动指定 Java 位置
  MINEAGENT_DEPLOY_DEBUG=1    打印额外调试卷查信息

游戏资源和 Java 优先从 BMCLAPI 下载，模组从 GitHub 最新正式 Release 下载。
部署默认不下载游戏素材；不运行 update-assets 也能启动，但只有英文且没有声音。
需要声音和其他语言时，运行生成的 update-assets 脚本。
部署完成后会生成 start-minecraft、start-mc-connect、update-assets 三个脚本，
它们也通过对应平台的部署入口选择同一个 Node.js 运行时。
游戏以离线身份 MineAgent（固定 UUID）启动，不能登录正版验证服务器。`);
}

function checkNodeVersion() {
  const major = Number.parseInt(process.versions.node.split('.')[0], 10);
  if (!Number.isFinite(major) || major < 20) {
    throw new Error(`需要 Node.js 20 或更高版本，当前是 ${process.versions.node}`);
  }
}

async function main() {
  checkNodeVersion();
  const mode = process.argv[2] || '--deploy';
  if (mode === '--help' || mode === '-h' || mode === 'help') {
    printHelp();
    return;
  }
  if (process.argv.length > 3) throw new Error(`多余的参数：${process.argv.slice(3).join(' ')}`);
  if (mode === '--deploy') await deploy();
  else if (mode === '--assets') await updateAssets();
  else if (mode === '--play') await playMinecraft();
  else if (mode === '--agent') await startAgent();
  else throw new Error(`未知参数：${mode}\n运行对应平台的部署脚本加 --help，或 node deploy.js --help 查看用法`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`\n错误：${errorText(error)}`);
    if (process.env.MINEAGENT_DEPLOY_DEBUG && error instanceof Error && error.stack) {
      console.error(error.stack);
    }
    process.exitCode = 1;
  });
}

module.exports = {
  parseZip,
  mirrorUrls,
  mavenRelative,
  rulesAllow,
  resolveLua,
  resolveJava,
  resolveAgentSourceCommit,
  readJarModId,
};
