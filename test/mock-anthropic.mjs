// Minimal stand-in for the Messages streaming API, for testing the proxy and the tool loop offline.
// Turn 1 asks for the ncs_louvre tool; turn 2 answers with the tool result it was sent.
import http from 'node:http';
const PORT = Number(process.env.MOCK_PORT) || 3199;
export const seen = [];
const ev = (res, type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
http.createServer((req, res) => {
  let b = ''; req.on('data', c => b += c); req.on('end', () => {
    const body = JSON.parse(b || '{}');
    seen.push(body);
    console.error('[mock]', req.method, req.url, 'model', body.model, 'fallbacks', body.fallbacks, 'msgs', body.messages?.length, 'tools', body.tools?.length);
    const last = body.messages.at(-1);
    const toolRes = Array.isArray(last.content) && last.content.find(c => c.type === 'tool_result');
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    ev(res, 'message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 0 } } });
    if (!toolRes) {
      ev(res, 'content_block_start', { index: 0, content_block: { type: 'tool_use', id: 'toolu_1', name: 'ncs_louvre', input: {} } });
      ev(res, 'content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: '{"model":"QF300","W":1850,"H":1450,"flow_m3s":5.6}' } });
      ev(res, 'content_block_stop', { index: 0 });
      ev(res, 'message_delta', { delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 5 } });
    } else {
      const r = JSON.parse(toolRes.content), dp = r.louvres[0].dp_Pa;
      const text = JSON.stringify({ reply: `QF300 at 5.6 m³/s: ${dp} Pa per panel.` });
      ev(res, 'content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
      for (const part of text.match(/.{1,12}/gs)) ev(res, 'content_block_delta', { index: 0, delta: { type: 'text_delta', text: part } });
      ev(res, 'content_block_stop', { index: 0 });
      ev(res, 'message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 20 } });
    }
    ev(res, 'message_stop', {});
    res.end();
  });
}).listen(PORT, () => console.error('[mock] listening on', PORT));
