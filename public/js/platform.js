/* ---------- platform services: AI assistant, browser storage, downloads ----------
   The rest of the app talks only to window.Platform, so the hosting environment can
   change without touching the modelling code. */
(function () {
  'use strict';

  /* ---------- IndexedDB key-value stores ---------- */
  const DB_NAME = 'solid-forge', DB_VER = 1, STORES = ['designs', 'meta', 'blobs'];
  let dbp = null;
  function openDB() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      if (!('indexedDB' in window)) { rej(new Error('IndexedDB is not available in this browser')); return; }
      const r = indexedDB.open(DB_NAME, DB_VER);
      r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error || new Error('could not open the design database'));
      r.onblocked = () => rej(new Error('the design database is open in an older tab; close it and reload'));
    });
    dbp.catch(() => { dbp = null; });
    return dbp;
  }
  // Runs fn(objectStore) in one transaction; resolves with the result of the IDBRequest fn returns.
  async function tx(store, mode, fn) {
    const db = await openDB();
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode), req = fn(t.objectStore(store));
      t.oncomplete = () => res(req ? req.result : undefined);
      t.onerror = () => rej(t.error || new Error('storage error'));
      t.onabort = () => rej(t.error && t.error.name === 'QuotaExceededError'
        ? new Error('this browser has run out of space for saved designs') : (t.error || new Error('storage aborted')));
    });
  }
  const kv = store => ({
    get: k => tx(store, 'readonly', s => s.get(k)),
    put: (k, v) => tx(store, 'readwrite', s => s.put(v, k)),
    del: k => tx(store, 'readwrite', s => s.delete(k)),
    async entries() {
      const db = await openDB();
      return new Promise((res, rej) => {
        const out = [], t = db.transaction(store, 'readonly'), c = t.objectStore(store).openCursor();
        c.onsuccess = () => { const cur = c.result; if (cur) { out.push([cur.key, cur.value]); cur.continue(); } };
        t.oncomplete = () => res(out);
        t.onerror = () => rej(t.error || new Error('storage error'));
      });
    }
  });
  const stores = Object.fromEntries(STORES.map(s => [s, kv(s)]));

  /* ---------- large mesh attachments ---------- */
  const assets = {
    async upload(blob) {
      const id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      await stores.blobs.put(id, blob);
      return { id };
    },
    async text(id) {
      const b = await stores.blobs.get(id);
      if (!b) throw new Error('missing');
      return typeof b === 'string' ? b : b.text();
    }
  };

  /* ---------- downloads ---------- */
  function download(filename, data) {
    const blob = data instanceof Blob ? data : new Blob([data]);
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = filename; a.rel = 'noopener';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  /* ---------- Claude assistant (server proxy at /api/chat) ---------- */
  let statusP = null;
  function aiStatus() {
    if (!statusP) statusP = fetch('api/status', { cache: 'no-store' })
      .then(r => r.ok ? r.json() : { ai: false })
      .catch(() => ({ ai: false }));
    return statusP;
  }

  const blobB64 = b => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] || '');
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });
  const IMG_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
  async function imageBlock(b) {
    let blob = b, type = b.type;
    if (!IMG_TYPES.includes(type)) { // e.g. SVG or HEIC: rasterise to PNG through a canvas
      const bmp = await createImageBitmap(b);
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
      c.getContext('2d').drawImage(bmp, 0, 0);
      blob = await new Promise(r => c.toBlob(r, 'image/png')); type = 'image/png';
    }
    return { type: 'image', source: { type: 'base64', media_type: type, data: await blobB64(blob) } };
  }

  class AIError extends Error { constructor(msg, code) { super(msg); this.code = code; } }

  // One streamed model turn through the server. Resolves with the final message object.
  async function turn(body, signal, onDelta) {
    const r = await fetch('api/chat', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body), signal
    });
    if (!r.ok) {
      let e = {}; try { e = await r.json(); } catch (_) {}
      throw new AIError(e.error || ('server error ' + r.status), e.code || (r.status === 429 ? 'rate_limited' : r.status === 503 ? 'not_granted' : 'server'));
    }
    const rd = r.body.getReader(), dec = new TextDecoder();
    let buf = '', final = null;
    for (;;) {
      const { value, done } = await rd.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
        let ev = 'message', data = '';
        for (const line of chunk.split('\n')) {
          if (line.startsWith('event:')) ev = line.slice(6).trim();
          else if (line.startsWith('data:')) data += line.slice(5).trim();
        }
        if (!data) continue;
        const d = JSON.parse(data);
        if (ev === 'text') onDelta(d.text || '');
        else if (ev === 'done') final = d.message;
        else if (ev === 'error') throw new AIError(d.error || 'unknown error', d.code);
      }
    }
    if (!final) throw new AIError('the connection closed before Claude finished', 'server');
    return final;
  }

  /* chat(messages, opts) -> {text}
     messages: [{role, content: string}], last one is the new user turn.
     opts: {tools:[{name, description, inputSchema, execute}], signal, onText({text}), images:[Blob], modelTier} */
  async function chat(messages, opts = {}) {
    const tools = opts.tools || [], byName = Object.fromEntries(tools.map(t => [t.name, t]));
    const msgs = messages.map(m => ({ role: m.role, content: m.content }));
    if (opts.images && opts.images.length) {
      const last = msgs[msgs.length - 1];
      const imgs = await Promise.all(opts.images.map(imageBlock));
      last.content = [...imgs, { type: 'text', text: String(last.content) }];
    }
    const toolDefs = tools.map(t => ({ name: t.name, description: t.description, input_schema: t.inputSchema || { type: 'object', properties: {} } }));
    let text = '';
    for (let step = 0; step < 12; step++) {
      let turnText = '';
      const msg = await turn({ messages: msgs, tools: toolDefs, tier: opts.modelTier || 'default' }, opts.signal, d => {
        turnText += d; text = turnText;
        if (opts.onText) opts.onText({ text });
      });
      const content = Array.isArray(msg.content) ? msg.content : [];
      const finalText = content.filter(b => b.type === 'text').map(b => b.text).join('');
      if (msg.stop_reason === 'refusal') throw new AIError('Claude declined this request.', 'refusal');
      if (msg.stop_reason !== 'tool_use') return { text: finalText || turnText };
      // Run the requested app tools and send every result back in one user turn.
      msgs.push({ role: 'assistant', content });
      const results = [];
      for (const b of content) {
        if (b.type !== 'tool_use') continue;
        const t = byName[b.name];
        let out, isErr = false;
        try {
          if (!t) throw new Error('unknown tool ' + b.name);
          const input = b.input && typeof b.input === 'object' ? b.input : {};
          out = await t.execute(input);
        } catch (e) { out = { error: String(e && e.message || e) }; isErr = true; }
        results.push({ type: 'tool_result', tool_use_id: b.id, content: JSON.stringify(out ?? null), ...(isErr ? { is_error: true } : {}) });
      }
      msgs.push({ role: 'user', content: results });
      if (opts.onText) opts.onText({ text: '' });
    }
    throw new AIError('Claude used too many tool steps; try a narrower request.', 'server');
  }

  window.Platform = { stores, assets, download, aiStatus, chat, AIError };
})();
