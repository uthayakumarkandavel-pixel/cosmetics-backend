const test=require('node:test');
const assert=require('node:assert/strict');

test('sample checkout phone follows Indian 10-digit format',()=>{assert.match('9876543210',/^[6-9]\d{9}$/);});
test('pin code validation accepts exactly six digits',()=>{assert.match('400001',/^\d{6}$/);assert.doesNotMatch('40001',/^\d{6}$/);});
