const assert=require('node:assert/strict');
const {parse,prepare,rtfToText,sample}=require('../core.js');
const block=(n)=>`?????${n%5+1}\n##### Вопрос ${n}?\n????? А\n????? Б\n????? В\n????? Г\n????? Д`;
const bank=parse(Array.from({length:500},(_,i)=>block(i)).join('\n')).questions;
assert.equal(bank.length,500);
for(const count of [30,500]){const test=prepare(bank,count);assert.equal(test.length,count);assert.equal(new Set(test.map(q=>q.id)).size,count);for(const q of test){const original=bank.find(b=>b.id===q.id);assert.equal(q.options[q.correct],original.options[original.correct])}}
assert.equal(parse(block(0)+'\n'+block(0)).duplicates,1);
assert.throws(()=>parse('##### Test\n????? One'));
assert.equal(rtfToText('{\\rtf1\\ansi\\ansicpg1251 {\\fonttbl{\\f0 Arial;}}\\uc1 \\u1041?\\u1044?\\par Test}'),'БД\nTest');
assert.equal(rtfToText("{\\rtf1\\ansi\\ansicpg1251 \\'c1\\'c4}"),'БД');
assert.equal(parse('##### '+sample.text+'\n'+sample.options.map(x=>'????? '+x).join('\n')).questions[0].correct,0);
console.log('PASS: 500-question parsing; 30/500 unique samples; shuffled answer keys; duplicate handling; malformed input; Cyrillic RTF Unicode and CP1251.');
