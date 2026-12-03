// Solid Forge web server: serves the app and proxies the design assistant to the Claude API.
//
//   ANTHROPIC_API_KEY   enables the assistant
//   ASSISTANT=on        enable it with credentials the SDK finds itself (e.g. after `ant auth login`)
//   PORT                default 3000
//   HOST                default 0.0.0.0
//   CLAUDE_MODEL        default claude-opus-5-5
//   CLAUDE_EFFORT       effort for text requests, default medium (photo/sketch requests use high)
//   AI_DISABLED=1       serve the app without the assistant

import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const THREE = path.join(ROOT, 'node_modules', 'three');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';
const EFFORT = process.env.CLAUDE_EFFORT || 'medium';
const MAX_BODY = 30 * 1024 * 1024; // requests carry the design JSON plus up to a few photos

let client = null;
if (process.env.AI_DISABLED !== '1') {
  try {
    const c = new Anthropic();
    if (c.apiKey || c.authToken || process.env.ASSISTANT === 'on') client = c;
  } catch (e) {
    console.warn('[solid-forge] assistant disabled: ' + e.message);
  }
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8'
};
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'content-security-policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self' blob: data:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'self'"
  ].join('; ')
};

function sendJSON(res, status, obj) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...SECURITY_HEADERS });
  res.end(JSON.stringify(obj));
}

async function serveFile(req, res, base, rel) {
  const file = path.normalize(path.join(base, rel));
  if (file !== base && !file.startsWith(base + path.sep)) return sendJSON(res, 403, { error: 'forbidden' });
  let st;
  try { st = await stat(file); } catch { return false; }
  if (st.isDirectory()) return serveFile(req, res, base, path.join(rel, 'index.html'));
  const etag = `"${st.size.toString(36)}-${st.mtimeMs.toString(36)}"`;
  const headers = {
    'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'cache-control': base === THREE ? 'public, max-age=31536000, immutable' : 'no-cache',
    etag, ...SECURITY_HEADERS
  };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); res.end(); return true; }
  res.writeHead(200, { ...headers, 'content-length': st.size });
  if (req.method === 'HEAD') { res.end(); return true; }
  createReadStream(file).pipe(res);
  return true;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error('request too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// Accept only the fields the app sends; the model and limits are chosen here, not by the browser.
function validChat(body) {
  if (!body || !Array.isArray(body.messages) || !body.messages.length || body.messages.length > 60) return null;
  for (const m of body.messages) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) return null;
    if (typeof m.content !== 'string' && !Array.isArray(m.content)) return null;
  }
  const tools = Array.isArray(body.tools) ? body.tools.slice(0, 20).map(t => ({
    name: String(t.name).slice(0, 64),
    description: String(t.description || '').slice(0, 2000),
    input_schema: t.input_schema && typeof t.input_schema === 'object' ? t.input_schema : { type: 'object', properties: {} }
  })) : [];
  return { messages: body.messages, tools, tier: body.tier === 'complex' ? 'complex' : 'default' };
}

function errorInfo(e) {
  if (e instanceof Anthropic.AuthenticationError) return { status: 503, code: 'not_granted', error: 'the server API key was rejected' };
  if (e instanceof Anthropic.PermissionDeniedError) return { status: 503, code: 'not_granted', error: 'this API key cannot use the configured model' };
  if (e instanceof Anthropic.RateLimitError) return { status: 429, code: 'rate_limited', error: 'rate limited' };
  if (e instanceof Anthropic.BadRequestError) return { status: 400, code: 'bad_request', error: e.message };
  if (e instanceof Anthropic.APIConnectionError) return { status: 502, code: 'server', error: 'could not reach the Claude API' };
  if (e instanceof Anthropic.APIError) return { status: e.status === 529 ? 429 : 502, code: e.status === 529 ? 'rate_limited' : 'server', error: e.message };
  return { status: 500, code: 'server', error: e && e.message || 'unknown error' };
}

async function chat(req, res) {
  if (!client) return sendJSON(res, 503, { error: 'assistant not configured', code: 'not_granted' });
  let body;
  try { body = validChat(JSON.parse(await readBody(req))); } catch (e) {
    return sendJSON(res, e.status || 400, { error: e.message || 'bad request' });
  }
  if (!body) return sendJSON(res, 400, { error: 'bad request' });

  const ac = new AbortController();
  res.on('close', () => { if (!res.writableFinished) ac.abort(); });

  let started = false;
  const sse = (event, data) => {
    if (!started) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no', ...SECURITY_HEADERS });
      started = true;
    }
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 64000,
      thinking: { type: 'adaptive' },
      output_config: { effort: body.tier === 'complex' ? 'high' : EFFORT },
      // If a safety classifier declines, the API retries on a suitable fallback model in the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages: body.messages,
      ...(body.tools.length ? { tools: body.tools } : {})
    }, { signal: ac.signal });
    stream.on('text', text => sse('text', { text }));
    const message = await stream.finalMessage();
    sse('done', { message: { content: message.content, stop_reason: message.stop_reason, model: message.model, usage: message.usage } });
    res.end();
  } catch (e) {
    if (ac.signal.aborted) { res.end(); return; }
    const info = errorInfo(e);
    console.error('[solid-forge] chat error:', info.status, info.error);
    if (started) { sse('error', { error: info.error, code: info.code }); res.end(); }
    else sendJSON(res, info.status, { error: info.error, code: info.code });
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = decodeURIComponent(url.pathname);
    if (p === '/api/status') return sendJSON(res, 200, { ai: !!client, images: true, model: client ? MODEL : null });
    if (p === '/api/chat') {
      if (req.method !== 'POST') return sendJSON(res, 405, { error: 'method not allowed' });
      return await chat(req, res);
    }
    if (p === '/healthz') return sendJSON(res, 200, { ok: true });
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendJSON(res, 405, { error: 'method not allowed' });
    const served = p.startsWith('/vendor/three/')
      ? await serveFile(req, res, THREE, p.slice('/vendor/three/'.length))
      : await serveFile(req, res, PUBLIC, p === '/' ? 'index.html' : p.slice(1));
    if (!served) sendJSON(res, 404, { error: 'not found' });
  } catch (e) {
    console.error(e);
    if (!res.headersSent) sendJSON(res, 500, { error: 'internal error' }); else res.end();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Solid Forge running at http://localhost:${PORT}`);
  console.log(client ? `Assistant: ${MODEL}` : 'Assistant: off (set ANTHROPIC_API_KEY to enable)');
});
