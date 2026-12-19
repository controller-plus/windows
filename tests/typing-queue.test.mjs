import test from 'node:test';
import assert from 'node:assert/strict';
import {TypingQueue} from '../runtime/typing-queue.mjs';

test('busy helper has one in flight, bounded pending work, backpressure, and owner cancellation',()=>{
 let now=0;const sent=[];let writable=true;
 const queue=new TypingQueue({clock:()=>now,send:f=>{sent.push(f);return writable}});
 for(let i=0;i<30;i++)assert(queue.submit('human',{action:'edit',delete:64,text:'é'.repeat(256)},320));
 assert.equal(sent.length,1);assert.equal(queue.pending.length,29);
 queue.discard('human');queue.acknowledge(sent[0].typingId);assert.equal(sent.length,1);
 writable=false;assert(queue.submit('other',{action:'edit',delete:1,text:'가'},2));
 assert.equal(queue.submit('other',{action:'edit',delete:0,text:'x'},1),false);
 queue.acknowledge(sent.at(-1).typingId);queue.drain();writable=true;
 assert(queue.submit('other',{action:'tap',key:'Enter'},1));now=1001;
 assert.equal(queue.submit('other',{action:'edit',delete:0,text:'late'},4),false);
 queue.reset();now=0;
 let accepted=0;for(let i=0;i<240;i++)if(queue.submit('flood',{action:'edit',delete:64,text:''},64))accepted++;
 assert(accepted<=193);assert(queue.pending.reduce((sum,x)=>sum+x.work,0)<=12288);
 assert(queue.pending.reduce((sum,x)=>sum+x.bytes,0)<=65536);
});
test('one phone changing controllers discards only its pending typing',()=>{
 const sent=[],queue=new TypingQueue({send:f=>sent.push(f)});
 queue.submit('a',{text:'in flight'},1);queue.submit('a',{text:'cancelled'},1);queue.submit('b',{text:'retained'},1);
 queue.discard('a');queue.acknowledge(sent[0].typingId);
 assert.deepEqual(sent.map(f=>f.text),['in flight','retained']);
});
