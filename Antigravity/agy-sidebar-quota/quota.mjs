import { execFile } from 'node:child_process';
import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';
import { promisify } from 'node:util';

const portFile = join(process.env.APPDATA, 'Antigravity', 'DevToolsActivePort');
const mode = process.argv[2];
const clients = new Map();
let requestId = 0;

async function listDesktopPages() {
  try {
    const [port, browserPath] = (await readFile(portFile, 'utf8')).trim().split(/\r?\n/);
    if (!/^\d{1,5}$/.test(port) || Number(port) > 65535 || !browserPath?.startsWith('/devtools/browser/')) return [];
    const origin = `http://127.0.0.1:${port}`;
    const response = await fetch(`${origin}/json/list`, { signal: AbortSignal.timeout(1800), redirect: 'error' });
    if (!response.ok) return [];
    return (await response.json()).flatMap(target => {
      if (target.type !== 'page' || !/\bAntigravity(?:\s+\(WSL:[^)]+\))?$/i.test(target.title || '')) return [];
      const page = URL.parse(target.url);
      const websocket = URL.parse(target.webSocketDebuggerUrl);
      const isLoopback = page?.hostname === '127.0.0.1' || page?.hostname === 'localhost' || page?.hostname === '[::1]';
      if (!['http:', 'https:'].includes(page?.protocol) || !isLoopback ||
          websocket?.origin !== `ws://127.0.0.1:${port}` || websocket.pathname !== `/devtools/page/${target.id}`) return [];
      return [{ key: `${port}/${target.id}/${page.origin}`, url: websocket.href, pageOrigin: page.origin }];
    });
  } catch {
    return [];
  }
}

function waitFor(socket, type, accept = () => true) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(new Error(`Timed out waiting for ${type}`)), 2500);
    function finish(error, value) {
      clearTimeout(timeout);
      socket.removeEventListener(type, onEvent);
      socket.removeEventListener('error', onDisconnect);
      socket.removeEventListener('close', onDisconnect);
      if (error) reject(error);
      else resolve(value);
    }
    function onEvent(event) {
      try {
        const value = accept(event);
        if (value !== undefined) finish(null, value);
      } catch (error) {
        finish(error);
      }
    }
    function onDisconnect() { finish(new Error('Antigravity debug connection closed')); }
    socket.addEventListener(type, onEvent);
    socket.addEventListener('error', onDisconnect, { once: true });
    socket.addEventListener('close', onDisconnect, { once: true });
  });
}

function call(socket, method, params) {
  const id = ++requestId;
  const response = waitFor(socket, 'message', event => {
    const message = JSON.parse(event.data);
    if (message.id !== id) return undefined;
    if (message.error) throw new Error(message.error.message);
    return message.result ?? null;
  });
  socket.send(JSON.stringify({ id, method, params }));
  return response;
}

async function connect(page, operation) {
  const socket = new WebSocket(page.url);
  try {
    await waitFor(socket, 'open');
    return await operation(socket);
  } catch (error) {
    socket.close();
    throw error;
  }
}

async function evaluate(socket, expression) {
  const reply = await call(socket, 'Runtime.evaluate', { expression, returnByValue: true });
  if (reply.exceptionDetails) throw new Error('Antigravity rejected the sidebar script');
  return reply.result?.value ?? null;
}

async function shortcutSignature({ AppPath, ShortcutDirs }) {
  const candidates = await Promise.all(ShortcutDirs.map(async directory => {
    const names = await readdir(directory).catch(() => []);
    return names.filter(name => /^antigravity.*\.lnk$/i.test(name)).map(name => join(directory, name));
  }));
  const paths = [AppPath, ...candidates.flat().sort()];
  const records = await Promise.all(paths.map(async path => {
    const file = await stat(path, { bigint: true }).catch(() => null);
    return file ? `${path}:${file.mtimeNs}:${file.ctimeNs}:${file.size}` : path;
  }));
  return records.join('\n');
}

async function watchShortcuts() {
  const stateFile = new URL('./install.json', import.meta.url);
  const readState = async () => JSON.parse((await readFile(stateFile, 'utf8')).replace(/^\uFEFF/, ''));
  let config = await readState().catch(() => null);
  if (!config?.AppPath || !Array.isArray(config.ShortcutDirs)) return;

  const manager = fileURLToPath(new URL('./manage.ps1', import.meta.url));
  const powershell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  let baseline = await shortcutSignature(config);
  for (;;) {
    await pause(15_000, undefined, { ref: false });
    try {
      if (await shortcutSignature(config) === baseline) continue;
      await promisify(execFile)(powershell,
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', manager, '-Action', 'Repair'],
        { windowsHide: true, timeout: 18_000 });
      config = await readState();
      baseline = await shortcutSignature(config);
    } catch {
      // Windows may still be replacing files. Retry on the next pass.
    }
  }
}

if (mode === '--status' || mode === '--remove') {
  const pages = await listDesktopPages();
  const results = await Promise.allSettled(pages.map(page => connect(page, async socket => {
    try {
      const expression = mode === '--status' ? 'window.__agySidebarQuota?.status() ?? null'
        : 'window.__agySidebarQuota?.dispose()';
      return await evaluate(socket, expression);
    } finally {
      socket.close();
    }
  })));
  if (mode === '--status') {
    const states = results.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : []);
    console.log(JSON.stringify({ desktopPages: pages.length, states }, null, 2));
    if (!states.some(state => state.visible && state.groups > 0)) process.exitCode = 1;
  }
} else {
  const script = await readFile(new URL('./sidebar.js', import.meta.url), 'utf8');
  void watchShortcuts();
  for (;;) {
    const pages = await listDesktopPages();
    const present = new Set(pages.map(page => page.key));
    for (const [key, socket] of clients) {
      if (present.has(key) && socket.readyState === WebSocket.OPEN) continue;
      clients.delete(key);
      socket.close();
    }
    await Promise.allSettled(pages.filter(page => !clients.has(page.key)).map(page => connect(page, async socket => {
      const source = `(${script.trim()})(${JSON.stringify(page.pageOrigin)});`;
      await call(socket, 'Page.addScriptToEvaluateOnNewDocument', { source });
      await evaluate(socket, source);
      clients.set(page.key, socket);
    })));
    await pause(pages.length ? 5000 : 12_000);
  }
}
