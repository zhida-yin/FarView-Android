// Offline, deterministic checks. Run with node Live/check-questions.mjs.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const scripts=await Promise.all(['labels','questions'].map(file=>
  readFile(new URL(file+'.js',import.meta.url),'utf8')));
let seed=33;
const math=Object.create(Math);
math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
const window={Observe:{
  palette:{红色:'#f00',蓝色:'#00f',绿色:'#0f0',黑色:'#000'},
  sample:(canvas,t)=>({color:t.color,share:t.share})
}};
for(const script of scripts)vm.runInNewContext(script,{window,Math:math});
const {FieldLabels:L,FieldQuestions:Q}=window;
assert.equal(L.object(-1),'');
assert.equal(L.object(601),'');
assert.equal(L.object('70'),'');
for(const [id,label] of [
  [0,'手风琴'],[49,'小鸟'],[52,'船'],[70,'建筑物'],[90,'汽车'],[96,'小猫'],[160,'小狗'],
  [257,'房屋'],[354,'办公楼'],[381,'人'],[466,'摩天大楼'],[553,'树'],[578,'船只'],[600,'西葫芦']
])assert.equal(L.object(id),label);
for(const [parent,child] of [
  ['行人','男孩'],['建筑物','摩天大楼'],['树','柳树'],['动物','麻雀'],['小鸟','麻雀'],
  ['交通工具','公交车'],['陆地车辆','汽车'],['船只','摩托艇'],['植物','枫树']
]){
  assert(L.info(parent).generic&&L.compatible(parent,child)&&L.compatible(child,parent),parent);
}
for(const [a,b] of [
  ['小猫','小狗'],['牛','绵羊'],['男人','女人'],['汽车','公交车'],['船','汽车'],
  ['麻雀','喜鹊'],['摩天大楼','灯塔'],['枫树','柳树'],['','']
])assert(!L.compatible(a,b)&&!L.compatible(b,a),a);

const canvas={width:1600,height:900};
const subject={label:'小鸟',named:true,w:.09,h:.05,color:'红色',share:.82};
const kinds=['category','color','shape','motion','nature'];
const found=new Set();
function check(t,previous=[]){
  const quiz=Q.make(canvas,t,previous);
  assert.equal(quiz.length,2);
  const pair=Array.from(quiz,q=>q.kind);
  assert.notEqual(...pair);
  assert(!(pair.includes('nature')&&pair.includes('category')));
  for(const q of quiz){
    found.add(q.kind);
    assert(kinds.includes(q.kind)&&q.q);
    assert.equal(q.options.length,3);
    assert.equal(new Set(q.options).size,3);
    assert(q.answer===null||q.options.includes(q.answer));
    if(q.kind==='category')assert.equal(q.answer,L.info(t.label).category);
    if(q.kind==='motion'){
      assert(L.info(t.label).canMove);
      assert.equal(q.answer,null);
    }
    if(q.kind==='color'){
      assert(t.share>=.6);
      assert.equal(q.answer,t.color);
      assert(q.options.every(option=>window.Observe.palette[option]));
    }
  }
  return pair;
}
const labels=new Set();
for(let id=0;id<=600;id++){
  const label=L.object(id);
  if(!label)continue;
  labels.add(label);
  assert(/^[\u4e00-\u9fff]+$/.test(label));
  assert(L.compatible(label,label));
  for(const share of [.5,.82]){
    const t={...subject,label,share};
    check(t,check(t));
  }
}
assert.equal(labels.size,588);
assert.deepEqual(found,new Set(kinds));

for(let i=0;i<100;i++){
  const previous=check(subject);
  assert(check(subject,previous).every(kind=>!previous.includes(kind)));
  const fixed=check({...subject,label:'建筑物'});
  assert(!fixed.includes('motion'));
  for(const other of [{manual:true},{scenic:true},{named:false},{label:undefined}]){
    const t={...subject,...other,share:.49};
    const quiz=Q.make(canvas,t);
    assert.deepEqual(Array.from(quiz,q=>q.kind).sort(),['nature','shape']);
    assert(quiz.every(q=>q.answer===null));
  }
}
console.log('PASS: Chinese labels, cross-shot compatibility and five question types');
