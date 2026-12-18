// Generate once per sight. The journal stores the resulting questions and
// option order, including a null answer for observations only the player can make.
window.FieldQuestions = (() => {
  'use strict';

  function shuffle(items){
    for(let i=items.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));
      [items[i],items[j]]=[items[j],items[i]];
    }
    return items;
  }

  function choices(answer,pool){
    const others=shuffle(pool.filter(x=>x!==answer)).slice(0,2);
    return shuffle([...others,answer]);
  }

  // Alternatives share a setting, but avoid overlapping answers such as
  // "vehicle" and "car", or "tree" and "plant".
  const scenes=[
    ['船','动物','人','浮标','建筑'],
    ['飞行器','风筝','动物','气球','云朵'],
    ['车','人','动物','标牌','信号灯','路灯'],
    ['建筑','树木','雕塑','山峰','塔吊'],
    ['人','动物','树木','车','建筑'],
    ['植物','动物','雕塑','石头','围栏'],
    ['水果','蔬菜','餐具','玩具'],
    ['食物','饮品','餐具','厨具'],
    ['机器','工具','零件','箱包'],
    ['衣物','帽子','鞋','配饰','箱包'],
    ['家具','灯具','门窗','家电','钟表'],
    ['球','玩具','乐器','文具','餐具']
  ];
  function alternatives({category,group},motion){
    // When paired with motion, keep several options that could move.
    if(category==='交通工具')return ['人','动物','球','风筝'];
    if(motion)return ['人','动物','车','船','飞行器'];
    const related=scenes.filter(row=>row.includes(category));
    if(related.length)return related[Math.floor(Math.random()*related.length)];
    if(group==='indoor')return ['家具','灯具','门窗','钟表'];
    return ['植物','动物','乐器','书本','衣物'];
  }

  function selectPair(kinds,previous){
    // Compare whole pairs. Greedy selection can force a repeated kind or
    // leave only nature + category, where one question gives the other away.
    const pairs=[];
    let best=Infinity;
    for(let i=0;i<kinds.length;i++){
      for(const b of kinds.slice(i+1)){
        const a=kinds[i];
        if(a==='category'&&b==='nature'||a==='nature'&&b==='category')continue;
        const repeat=Number(previous.includes(a))+Number(previous.includes(b));
        if(repeat<best){pairs.length=0;best=repeat;}
        if(repeat===best)pairs.push([a,b]);
      }
    }
    return shuffle(pairs[Math.floor(Math.random()*pairs.length)]);
  }

  function make(canvas,t,previousKinds=[]){
    const {sample,palette}=window.Observe;
    const {color,share}=sample(canvas,t);
    const scenic=t.manual||t.scenic;
    const info=t.named===true&&!scenic?window.FieldLabels.info(t.label):null;
    const kinds=['shape'];
    if(info?.category)kinds.push('category');
    if(share>=.6&&Object.prototype.hasOwnProperty.call(palette,color))kinds.push('color');
    // For an unlabelled patch the player can still judge natural vs. made.
    if(info?.group!=='person'&&info?.category!=='身体部位')kinds.push('nature');
    if(info?.canMove)kinds.push('motion');

    const pair=selectPair(kinds,previousKinds);
    return pair.map(kind=>{
      switch(kind){
        case 'category':
          return {kind,q:'圈里的目标更像哪一类？',answer:info.category,
            options:choices(info.category,alternatives(info,pair.includes('motion')))};
        case 'color':
          return {kind,q:'圈中央，哪种颜色最显眼？',answer:color,options:choices(color,Object.keys(palette))};
        case 'shape':{
          // Keep this order in sync with shapeIcon. A hand-picked square
          // or landscape crop says nothing about the subject's proportions.
          if(scenic)return {kind,q:'圈里的轮廓更像哪一种？',answer:null,options:['波浪形','尖角形','团块形']};
          const options=['横向较宽','宽高接近','纵向较高'];
          const ratio=t.w*canvas.width/(t.h*canvas.height);
          const answer=info?.category&&Number.isFinite(ratio)&&ratio>0?options[ratio>1.27?0:ratio<.79?2:1]:null;
          return {kind,q:'它的外形更接近哪一种？',answer,options};
        }
        case 'nature':
          return {kind,q:'你觉得圈里的东西是怎么来的？',options:['自然形成','人工制成','看不清'],
            answer:info?.natural==null?null:info.natural?'自然形成':'人工制成'};
        case 'motion':
          return {kind,q:'再看看实景，它的位置在变吗？',answer:null,options:['在移动','没移动','看不清']};
      }
    });
  }

  return {make};
})();
