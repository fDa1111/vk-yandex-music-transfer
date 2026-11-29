import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const src=await readFile(new URL('./vk-audit.js',import.meta.url),'utf8');
const window={};
vm.runInNewContext(src,{window,Number,String,Array,Set,Error});
const {compare,snapshot}=window.MusicBridgeAudit;
const input=[
 {name:'РАЗРЫВНАЯ',kind:'playlist',source:'vk',tracks:[{artist:'a',title:'b'}],totalCount:3,unavailableCount:2,missingTracks:[{position:2},{position:3}]},
 {name:'Antipositive, Pt.1',kind:'album',source:'vk',tracks:[]},
 {name:'8D Music',kind:'collection',source:'vk',tracks:[{artist:'a',title:'b'}]},
 {name:'Дубль',kind:'playlist',source:'vk',tracks:[]},
 {name:'Дубль',kind:'playlist',source:'vk',tracks:[]},
 {name:'Не из ВК',kind:'file',source:'file',tracks:[]}
];
const compared=compare(input,{playlistsText:'РАЗРЫВНАЯ\n8D Music\nДубль\nДубль\nПотеряна',
 albumsText:'Antipositive, Pt.1'});
assert.equal(compared.requested,6);
assert.equal(compared.found,5);
assert.equal(compared.counts.matched,4);
assert.equal(compared.counts.unknownType,1);
assert.equal(compared.counts.notFound,1);
assert.equal(compared.unlisted.length,0);
const mixed=compare([{name:'ONE',source:'vk',kind:'album'}],{playlistsText:'one'});
assert.equal(mixed.counts.differentType,1);
assert.equal(compare(input,{}).requested,0);
const report=snapshot(input,compared);
assert.equal(report.lists.length,5);
assert.deepEqual(Array.from(report.lists[0].unavailablePositions),[2,3]);
assert.equal(report.collectionAudit,null);
assert.ok(!JSON.stringify(report).includes('Не из ВК'));
assert.ok(!JSON.stringify(report).includes('artist'));
console.log('PASS: VK collection audit comparison, duplicates, uncertain types, private-safe export');
