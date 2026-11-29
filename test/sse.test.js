import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSseParser } from '../src/sse.js';
test('SSE survives network fragmentation, CRLF and heartbeat',()=>{
 const values=[],parse=createSseParser(x=>values.push(x));
 parse(': heartbeat\r\n\r\ndata: {"type":"answer_');parse('delta","text":"仓库"}\r');parse('\n\r\ndata: {"type":"done"}\n\n');
 assert.deepEqual(values,[{type:'answer_delta',text:'仓库'},{type:'done'}]);
});
test('SSE retains multiple data lines',()=>{const out=[],parse=createSseParser(x=>out.push(x));parse('data: {"a":\ndata: 1}\n\n');assert.deepEqual(out,[{a:1}]);});

test('SSE handles malformed JSON without throwing and flushes trailing EOF frame',()=>{
 const out=[],errors=[];
 const parse=createSseParser(x=>out.push(x),(err,raw)=>errors.push({err,raw}));
 parse('data: {bad json\n\ndata: {"ok":1}\n\ndata: {"eof":true}');
 assert.deepEqual(out,[{ok:1}]);
 assert.equal(errors.length,1);
 assert.equal(errors[0].raw,'{bad json');
 parse('',true);
 assert.deepEqual(out,[{ok:1},{eof:true}]);
});
