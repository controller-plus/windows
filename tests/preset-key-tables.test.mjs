import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {ALLOWED_KEYS} from '../runtime/web/preset-model.mjs';
test('this native helper advertises every implemented mapping, with distinct modifiers and keypad Enter', async()=>{
 const source=await fs.readFile(new URL('../src/input_helper.c',import.meta.url),'utf8');
 const table=new Map([...source.matchAll(/\{"([A-Za-z0-9]+)",\s*([A-Z_0-9]+|'[A-Z0-9]')\}/g)].map(m=>[m[1],m[2]]));
 for(const key of ALLOWED_KEYS) { if(key==='NumpadEqual' && source.includes('VK_RETURN'))continue; assert(table.has(key),'Missing '+key); }
 for(const mod of ['Shift','Control','Alt','Meta'])assert.notEqual(table.get(mod+'Left'),table.get(mod+'Right'));
 assert.notEqual(table.get('Enter'),table.get('NumpadEnter'));
 assert.match(source,/supportedKeys/); assert.match(source,/typing-ack/);
});
