import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSseParser } from '../src/sse.js';
test('SSE survives network fragmentation, CRLF and heartbeat',()=>{
 const values=[],parse=createSseParser(x=>values.push(x));
 parse(': heartbeat\r\n\r\ndata: {"type":"answer_');parse('delta","text":"仓库"}\r');parse('\n\r\ndata: {"type":"done"}\n\n');
 assert.deepEqual(values,[{type:'answer_delta',text:'仓库'},{type:'done'}]);
});
test('SSE retains multiple data lines',()=>{const out=[],parse=createSseParser(x=>out.push(x));parse('data: {"a":\ndata: 1}\n\n');assert.deepEqual(out,[{a:1}]);});
