import assert from 'node:assert/strict';
import { parseCsvRecords } from '../server/csv.mjs';

const records = parseCsvRecords('\uFEFFprompt,optionA,optionB,correctIndex\r\n"Which, option?",One,Two,0\r\n"Explain:\nchoose carefully",A,"It said ""yes""",1\r\n\r\n');
assert.deepEqual(records, [
  ['prompt', 'optionA', 'optionB', 'correctIndex'],
  ['Which, option?', 'One', 'Two', '0'],
  ['Explain:\nchoose carefully', 'A', 'It said "yes"', '1'],
]);

assert.throws(
  () => parseCsvRecords('prompt,optionA\n"Unclosed,answer'),
  /unclosed quoted field/,
  'an unterminated quoted field should return a readable validation error',
);

console.log('CSV parser tests passed: quoted delimiters, newlines, escaped quotes, blank rows, and malformed quote rejection.');
