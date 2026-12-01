(() => {
  'use strict';
  const ns = 'http://www.w3.org/2000/svg';
  const original = window.EFP_EXAMPLE;
  let rice = null;

  function add(parent, tag, attrs, text) {
    const n = document.createElementNS(ns,tag);
    for (const [key,value] of Object.entries(attrs)) n.setAttribute(key,value);
    if (text!==undefined) n.textContent=text;
    if (parent) parent.append(n);
    return n;
  }

  function fromDrawing(svg,name) {
    return window.EfpTemplate.parse(new XMLSerializer().serializeToString(svg),name);
  }

  function riceTemplate() {
    if (rice) return rice;
    const svg=add(null,'svg',{viewBox:'0 0 880 225'});
    const shapes=original.shapes;
    const first=shapes[0].center, span=shapes[shapes.length-1].center-first;
    shapes.forEach((shape,i)=>{
      const cx=66+(shape.center-first)/span*748;
      const name=original.samples[i];
      add(svg,shape.tag,{
        id:name,transform:'translate('+(cx-shape.center*1.72)+' '+(182-149*1.72)+') scale(1.72)',
        [shape.tag==='path'?'d':'points']:shape.geom,fill:'#eaede9',stroke:'#293831',
        'stroke-width':0.77,'stroke-linejoin':'round','stroke-linecap':'round'
      });
      add(svg,'text',{x:cx,y:212,'text-anchor':'middle','font-size':15,fill:'#516258'},name);
    });
    rice=fromDrawing(svg,'水稻雌蕊.svg');
    return rice;
  }

  function sampleGrid(names) {
    const columns=Math.min(names.length,Math.max(3,Math.min(12,Math.ceil(Math.sqrt(names.length*2.5)))));
    const gap=10;
    const w=115,h=73;
    const rows=Math.ceil(names.length/columns);
    const svg=add(null,'svg',{viewBox:'0 0 '+(columns*w+gap)+' '+(rows*h+gap)});
    names.forEach((name,index)=>{
      const x=gap+(index%columns)*w,y=gap+Math.floor(index/columns)*h;
      const rect=add(svg,'rect',{id:'sample-'+index,x,y,width:w-gap,height:42,rx:4,fill:'#eff2ed',stroke:'#738177','stroke-width':1});
      add(rect,'title',{},name);
      const chars=Array.from(name);
      const display=chars.length<=14?name:chars.slice(0,12).join('')+'…';
      add(svg,'text',{x:x+(w-gap)/2,y:y+58,'text-anchor':'middle','font-size':12,fill:'#31483c'},display);
    });
    const t=fromDrawing(svg,'样本色块.svg');
    for (const region of t.regions) {
      const id=/^sample-(\d+)$/.exec(region.sourceId);
      if (id) t.mapping[region.id]=names[Number(id[1])];
    }
    return t;
  }

  function resolve(custom,names) {
    if (custom) return {kind:'custom',template:window.EfpTemplate.reconcile(custom,names)};
    if (names.length===original.samples.length && names.every((name,i)=>name===original.samples[i])) {
      return {kind:'rice',template:null};
    }
    if (names.length===original.samples.length && names.every(name=>original.samples.includes(name))) {
      return {kind:'rice',template:window.EfpTemplate.reconcile(riceTemplate(),names)};
    }
    return {kind:'grid',template:sampleGrid(names)};
  }
  window.EfpStudioTemplate=Object.freeze({riceTemplate,resolve});
})();
