(() => {
  'use strict';
  const NS='http://www.w3.org/2000/svg';
  const XLINK='http://www.w3.org/1999/xlink';
  const INK='http://www.inkscape.org/namespaces/inkscape';
  const drawTags=new Set('path polygon polyline rect circle ellipse line'.split(' '));
  const keep=new Set('svg g path polygon polyline rect circle ellipse line text tspan title desc defs linearGradient radialGradient stop clipPath mask pattern symbol use a'.split(' '));
  const definition=new Set(['defs','linearGradient','radialGradient','clipPath','mask','pattern']);
  const prop=new Set('fill stroke color fill-rule clip-rule fill-opacity stroke-opacity opacity stroke-width stroke-miterlimit stroke-linejoin stroke-linecap stroke-dasharray stroke-dashoffset vector-effect display visibility font-family font-size font-weight font-style text-anchor dominant-baseline alignment-baseline letter-spacing word-spacing text-decoration stop-color stop-opacity clip-path mask mask-type overflow paint-order'.split(' '));
  const lengths=new Set('x y x1 y1 x2 y2 width height cx cy fx fy r rx ry fr offset dx dy textLength stroke-dashoffset stroke-width stroke-miterlimit stroke-opacity fill-opacity stop-opacity opacity font-size letter-spacing word-spacing'.split(' '));
  const plainGeom=new Set('d points viewBox transform gradientTransform patternTransform patternUnits patternContentUnits maskUnits maskContentUnits gradientUnits spreadMethod clipPathUnits preserveAspectRatio lengthAdjust rotate'.split(' '));
  const cached=new WeakMap(), recovered=new WeakMap();
  const safeChars=/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g;
  const number='[+-]?(?:\\d*\\.\\d+|\\d+\\.?\\d*)(?:[Ee][+-]?\\d+)?';
  const scalar=new RegExp('^'+number+'(?:px|pt|mm|cm|in|pc|em|ex|%)?$','i');
  const numArray=new RegExp('^\\s*'+number+'(?:[\\s,]+'+number+')*\\s*$');
  const transform=/^(?:(?:matrix|translate|scale|rotate|skewX|skewY)\s*\([\s,0-9.eE+\-]+\)[\s,]*)+$/;
  const fragment=/^url\(\s*['"]?#([^\s()"']+)['"]?\s*\)(?:\s+(.+))?$/i;
  let nextRender=0;
  const xml=new XMLSerializer();
  function elt(tag){return document.createElementNS(NS,tag);}
  function srcName(node){return node.getAttribute('data-origin-name')||node.getAttributeNS(INK,'label')||node.getAttribute('aria-label')||
    Array.from(node.children).find(c=>c.localName==='title')?.textContent?.trim()||node.getAttribute('id')||'';}
  function rulesIn(documentNode){
    const rules=[];let dropped=false;
    for(const style of documentNode.getElementsByTagNameNS(NS,'style')){
      const str=style.textContent.replace(/\/\*[\s\S]*?\*\//g,'');
      if(str.includes('@'))dropped=true;
      for(const m of str.matchAll(/([^{}]+)\{([^{}]*)\}/g)){
        for(const s of m[1].split(',')){
          const selector=s.trim();
          if(selector.length>150||!/^[-\w\u0080-\uFFFF#.>*\s]+$/u.test(selector)){dropped=true;continue;}
          const idCount=(selector.match(/#/g)||[]).length, classes=(selector.match(/\./g)||[]).length;
          const tagCount=(selector.match(/(?:^|[\s>])\s*[\w-]+/g)||[]).length;
          const declarations=readDeclarations(m[2]);
          if(declarations.length)rules.push({selector,declarations,specificity:idCount*10000+classes*100+tagCount});
          if(rules.length>1800)throw Error('此 SVG 的样式规则过多。请将样式转换为对象属性后重新导入。');
        }
      }
    }
    return {rules,dropped};
  }
  function readDeclarations(text){
    return text.split(';').flatMap(part=>{
      const colon=part.indexOf(':');if(colon<0)return [];
      const name=part.slice(0,colon).trim().toLowerCase();
      if(!prop.has(name))return [];
      const input=part.slice(colon+1).trim(),important=/!\s*important\s*$/i.test(input);
      return [{name,value:input.replace(/\s*!\s*important\s*$/i,''),important}];
    });
  }
  function properties(node,rules){
    const final=new Map();
    const set=(decl,spec)=>{
      const rank=spec+(decl.important?1e8:0);
      if(!final.has(decl.name)||rank>=final.get(decl.name).rank)final.set(decl.name,{value:decl.value,rank});
    };
    for(const a of node.attributes)if(!a.namespaceURI&&prop.has(a.name))set({name:a.name,value:a.value},-1);
    for(const rule of rules){try{if(node.matches(rule.selector))rule.declarations.forEach(d=>set(d,rule.specificity));}catch{/* unsupported CSS selector */}}
    readDeclarations(node.getAttribute('style')||'').forEach(d=>set(d,1e7));
    return final;
  }
  function viewbox(s){
    if(!s||!numArray.test(s))return null;
    const v=s.trim().split(/[\s,]+/).map(Number);
    return v.length===4&&v.every(Number.isFinite)&&v[2]>0&&v[3]>0?v:null;
  }
  function physical(value){
    const m=/^([+.\dEe-]+)\s*(px|pt|mm|cm|in|pc)?$/i.exec((value||'').trim());
    if(!m)return 0;
    const p=Number(m[1])*({px:1,pt:96/72,mm:96/25.4,cm:96/2.54,in:96,pc:16}[(m[2]||'px').toLowerCase()]);
    return Number.isFinite(p)&&p>0?p:0;
  }
  function solidColor(v){
    if(/^(none|currentcolor|inherit|transparent)$/i.test(v))return true;
    if(!/^(#[\da-f]{3,8}|[a-z]{1,32}|(?:rgb|hsl)a?\([\d\s.,%+\-/a-z]+\))$/i.test(v))return false;
    return CSS.supports('color',v);
  }
  function ordinary(key,v){
    if(lengths.has(key))return v.trim().split(/[\s,]+/).every(n=>scalar.test(n));
    if(key==='d')return /^[MmLlHhVvCcSsQqTtAaZz\s,0-9eE+.-]*$/.test(v);
    if(key==='points'||key==='rotate')return /^[0-9Ee.,+\-\s]+$/.test(v);
    if(key==='viewBox')return Boolean(viewbox(v));
    if(key==='transform'||key==='gradientTransform'||key==='patternTransform')return transform.test(v);
    if(key==='stroke-dasharray')return v==='none'||v.trim().split(/[\s,]+/).every(n=>scalar.test(n));
    if(key==='font-family')return /^[\p{L}\p{M}\p{N} "'_,.-]+$/u.test(v)&&v.length<400;
    return v.length<140&&/^[\w\s.-]+$/.test(v);
  }
  function effective(n,key,fallback){
    for(let p=n;p;p=p.parentElement){if(p.hasAttribute(key))return p.getAttribute(key);}
    return fallback;
  }
  function build(markup,name){
    if(typeof markup!=='string'||!markup.trim())throw Error('SVG 文件为空。');
    if(markup.length>12*1024*1024)throw Error('请使用小于 12 MB 的矢量 SVG。');
    // Strip only a simple, recognised public SVG prolog. Never hand a DTD to the parser.
    markup=markup.replace(/<!DOCTYPE\s+svg\s+PUBLIC\s+(['"])-\/\/W3C\/\/DTD SVG [^"'<>\[\]]{1,28}\/\/EN\1\s+(['"])https?:\/\/www\.w3\.org\/[^"'< >\[\]]+\.dtd\2\s*>/i,'')
      .replace(/<!DOCTYPE\s+svg\s*>/i,'');
    if(/<!\s*(DOCTYPE|ENTITY)\b/i.test(markup))throw Error('请将文件另存为不含文档类型或实体声明的 SVG。');
    const doc=new DOMParser().parseFromString(markup,'image/svg+xml'),source=doc.documentElement;
    if(!source||source.namespaceURI!==NS||source.localName!=='svg'||doc.getElementsByTagName('parsererror').length)throw Error('无法读取 SVG，请确认文件是有效的 SVG 矢量图。');
    const nodes=Array.from(source.querySelectorAll('*'));
    if(nodes.length>50000)throw Error('SVG 超过 50,000 个对象，请先简化图形。');
    const {rules,dropped}=rulesIn(doc);
    const original=new Map(), globalIds=new Map(), notes=new Set();
    let idSequence=0,built=0;
    for(const n of [source,...nodes]){
      const i=n.getAttribute('id');if(i&&!original.has(i)){original.set(i,n);globalIds.set(i,'n'+(++idSequence));}
      if(n.localName==='image')notes.add('位图图像已略过');
      if(n.hasAttribute('filter')||['marker-start','marker-mid','marker-end'].some(k=>n.hasAttribute(k)))notes.add('滤镜或线端标记已略过');
    }
    if(dropped)notes.add('仅保留静态图形样式');
    const getId=(id,ctx)=>{
      for(let j=ctx.length-1;j>=0;j--)if(ctx[j].has(id))return ctx[j].get(id);
      return null;
    };
    function assign(n,k,v,ctx){
      v=v.trim();
      if(!v)return;
      if(k==='fill'||k==='stroke'||k==='clip-path'||k==='mask'||k==='color'||k==='stop-color'){
        const loc=fragment.exec(v);
        if(loc){
          const ref=getId(loc[1],ctx),target=original.get(loc[1]);
          const allowed=k==='clip-path'?target?.localName==='clipPath':k==='mask'?target?.localName==='mask':['linearGradient','radialGradient','pattern'].includes(target?.localName);
          if(ref&&allowed){n.setAttribute(k,'url(#'+ref+')');return;}
          if(k==='fill'||k==='stroke'){n.setAttribute(k,loc[2]&&solidColor(loc[2])?loc[2]:'none');}
          return;
        }
        if(k==='clip-path'||k==='mask'){if(v==='none')n.setAttribute(k,'none');return;}
        if(solidColor(v))n.setAttribute(k,v);
        return;
      }
      if(ordinary(k,v))n.setAttribute(k,v);
    }
    function copyAttributes(src,out,ctx,skip=new Set()){
      const srcId=src.getAttribute('id'), sourceId=src.getAttribute('data-origin-id')||srcId;
      if(srcId&&getId(srcId,ctx))out.setAttribute('id',getId(srcId,ctx));
      if(sourceId)out.setAttribute('data-origin-id',sourceId);
      const n=srcName(src);if(n)out.setAttribute('data-origin-name',n.slice(0,700));
      const space=src.getAttributeNS('http://www.w3.org/XML/1998/namespace','space');
      if(space==='preserve'||space==='default')out.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space',space);
      for(const a of src.attributes){
        if(!a.namespaceURI&&!skip.has(a.name)&&(plainGeom.has(a.name)||lengths.has(a.name)))assign(out,a.name,a.value,ctx);
      }
      for(const [k,p] of properties(src,rules))if(!skip.has(k))assign(out,k,p.value,ctx);
    }
    function clean(src,ctx,ancestry,depth,asInstance=false){
      if(depth>160||++built>65000)throw Error('SVG 的嵌套或引用过多，请先简化图形。');
      if(src.namespaceURI!==NS)return null;
      const t=src.localName;
      if(!keep.has(t)){if(['filter','marker','switch','foreignObject','textPath','meshgradient','hatch','flowRoot'].includes(t))notes.add('部分特殊绘图效果已略过');return null;}
      if(t==='symbol'&&!asInstance)return null;
      if(t==='use'){
        const h=src.getAttribute('href')||src.getAttributeNS(XLINK,'href')||'';
        const target=h.startsWith('#')?original.get(h.slice(1)):null;
        if(!target||ancestry.has(target)||!keep.has(target.localName)){notes.add('不可用的引用已略过');return null;}
        const g=elt('g');copyAttributes(src,g,ctx,new Set(['x','y','width','height']));
        if(!g.hasAttribute('data-origin-name'))g.setAttribute('data-origin-name',srcName(target));
        const local=new Map();
        for(const member of [target,...target.querySelectorAll('[id]')]){
          const i=member.getAttribute('id');if(i)local.set(i,'n'+(++idSequence));
        }
        const next=new Set(ancestry);next.add(target);
        const child=clean(target,[...ctx,local],next,depth+1,true);
        if(!child)return null;
        if(child.localName==='svg'){
          for(const key of ['x','y','width','height']){if(src.hasAttribute(key))assign(child,key,src.getAttribute(key),ctx);}
          g.append(child);
        } else if(src.hasAttribute('x')||src.hasAttribute('y')){
          // A nested viewport preserves percentage/unit use offsets as well as numeric shifts.
          const px=src.getAttribute('x')||'0',py=src.getAttribute('y')||'0';
          const wrapper=elt('svg');assign(wrapper,'x',px,ctx);assign(wrapper,'y',py,ctx);
          wrapper.setAttribute('width','100%');wrapper.setAttribute('height','100%');wrapper.setAttribute('overflow','visible');
          g.append(wrapper);wrapper.append(child);
        } else g.append(child);
        return g;
      }
      const out=elt(t==='a'?'g':t==='symbol'?'svg':t);
      copyAttributes(src,out,ctx);
      if((t==='linearGradient'||t==='radialGradient'||t==='pattern')){
        const href=src.getAttribute('href')||src.getAttributeNS(XLINK,'href')||'';
        const target=href.startsWith('#')&&original.get(href.slice(1));
        if(target&&(t==='pattern'?target.localName==='pattern':['linearGradient','radialGradient'].includes(target.localName))){
          const id=getId(href.slice(1),ctx);if(id)out.setAttribute('href','#'+id);
        }
      }
      if(t==='title'||t==='desc'){out.textContent=src.textContent;return out;}
      for(const child of src.childNodes){
        if(child.nodeType===1){const safe=clean(child,ctx,ancestry,depth+1);if(safe)out.append(safe);}
        else if(child.nodeType===3&&(t==='text'||t==='tspan'))out.append(document.createTextNode(child.textContent));
      }
      return out;
    }
    const root=clean(source,[globalIds],new Set(),0);
    const retainedIds=new Set([root,...root.querySelectorAll('[id]')].map(n=>n.id).filter(Boolean));
    for(const node of [root,...root.querySelectorAll('*')]){
      for(const a of ['fill','stroke','clip-path','mask','href']){
        const raw=node.getAttribute(a),m=raw&&(/^url\(#([^\)]+)\)$/.exec(raw)||(/^#(.+)$/.exec(a==='href'?raw:'')));
        if(m&&!retainedIds.has(m[1]))node.removeAttribute(a);
      }
    }
    let vb=viewbox(root.getAttribute('viewBox'));
    if(!vb){
      const w=physical(source.getAttribute('width')),h=physical(source.getAttribute('height'));
      if(w&&h)vb=[0,0,w,h];
      else {
        const ghost=document.createElement('div');ghost.style.cssText='position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none';
        // IDs and URL references are isolated from the surrounding page during measurement.
        const shadow=ghost.attachShadow({mode:'closed'});document.body.append(ghost);shadow.append(root);
        try{const box=root.getBBox();if(box.width>0&&box.height>0)vb=[box.x,box.y,box.width,box.height];}finally{root.remove();ghost.remove();}
      }
    }
    if(!vb)throw Error('SVG 缺少可用的画布尺寸或 viewBox。');
    root.setAttribute('viewBox',vb.join(' '));root.setAttribute('width',vb[2]);root.setAttribute('height',vb[3]);
    const regs=[],groups=[];
    function scan(node,family,hidden){
      const t=node.localName;if(definition.has(t))return;
      const invisible=hidden||node.getAttribute('display')==='none'||node.getAttribute('visibility')==='hidden'||(node.hasAttribute('opacity')&&Number(node.getAttribute('opacity'))===0);
      if(invisible)return;
      let chain=family;
      if(t==='g'||(t==='svg'&&node!==root)){
        const gr={id:'g'+(groups.length+1),label:node.getAttribute('data-origin-name')||'',sourceId:node.getAttribute('data-origin-id')||'',ids:[]};
        groups.push(gr);node.setAttribute('data-group',gr.id);chain=[...family,gr];
      }
      if(drawTags.has(t)){
        const d=node.getAttribute('d')||'';
        const geometry=t!=='path'||(/[LlHhVvCcSsQqTtAa]/.test(d)||(d.match(/[+-]?(?:\d*\.\d+|\d+\.?\d*)(?:[Ee][+-]?\d+)?/g)||[]).length>=4);
        const hasFill=t!=='line'&&effective(node,'fill','black')!=='none';
        const hasStroke=effective(node,'stroke','none')!=='none';
        if(geometry&&(hasFill||hasStroke)){
          const id='r'+(regs.length+1), sourceId=node.getAttribute('data-origin-id')||'';
          const reg={id,sourceId,label:node.getAttribute('data-origin-name')||sourceId||'区域 '+(regs.length+1),
            type:t,group:chain.length?chain[chain.length-1].id:null,paint:hasFill?'fill':'stroke'};
          regs.push(reg);node.setAttribute('data-region',id);for(const g of chain)g.ids.push(id);
        }
      }
      for(const child of node.children)scan(child,chain,invisible);
    }
    scan(root,[],false);
    if(!regs.length)throw Error('没有找到可填色的矢量区域。请上传包含路径、多边形、直线或基本形状的 SVG。');
    const useful=groups.filter(g=>g.ids.length);
    useful.forEach((g,i)=>{if(!g.label)g.label='组合 '+(i+1);});
    const tpl={name:String(name||'template.svg').replace(safeChars,''),svg:xml.serializeToString(root),
      viewBox:vb,regions:regs,groups:useful,mapping:{},warnings:Array.from(notes)};
    cached.set(tpl,root);
    return tpl;
  }
  const norm=value=>String(value).normalize('NFKC').trim().toLocaleLowerCase('en-US');
  function reconcile(template,sampleNames){
    if(!template)return null;
    const options=new Set(sampleNames),lookup=new Map();
    sampleNames.forEach(s=>{const k=norm(s);lookup.set(k,lookup.has(k)?null:s);});
    const match=value=>options.has(value)?value:lookup.get(norm(value));
    const ids=new Set(template.regions.map(r=>r.id)), mapping={};
    for(const [id,s] of Object.entries(template.mapping||{}))if(ids.has(id)&&(s===null||options.has(s)))mapping[id]=s;
    // Nested groups take precedence over the enclosing group; an explicit shape ID wins.
    for(const group of Array.from(template.groups||[]).reverse()){
      const sample=match(group.sourceId)||match(group.label);
      if(sample)for(const id of group.ids)if(!Object.hasOwn(mapping,id))mapping[id]=sample;
    }
    for(const reg of template.regions){
      const sample=match(reg.sourceId)||match(reg.label);
      if(sample&&!Object.hasOwn(template.mapping||{},reg.id))mapping[reg.id]=sample;
      else if(sample&&!options.has(template.mapping?.[reg.id])&&template.mapping?.[reg.id]!==null)mapping[reg.id]=sample;
    }
    return cloneTemplate(template,mapping);
  }
  function cloneTemplate(tpl,mapping){
    const result={...tpl,mapping,paintModes:{...(tpl.paintModes||{})}};
    if(cached.has(tpl))cached.set(result,cached.get(tpl));
    return result;
  }
  function missing(tpl,names){const used=new Set(Object.values(tpl?.mapping||{}));return names.filter(n=>!used.has(n));}
  function render(tpl,config={},opts={}){
    if(!tpl)throw Error('请选择 SVG 模板。');
    let stored=cached.get(tpl);
    if(!stored){
      // Never insert persisted markup into a live document without rebuilding the allowlisted tree.
      let rebuilt=recovered.get(tpl);
      if(!rebuilt){rebuilt=build(tpl.svg,tpl.name);recovered.set(tpl,rebuilt);}
      stored=cached.get(rebuilt);cached.set(tpl,stored);
    }
    const root=stored.cloneNode(true);
    const prefix='efpt'+(++nextRender)+'_'+String(opts.prefix||'').replace(/[^\w-]/g,'').slice(0,70)+'_';
    const regionLookup=new Map(tpl.regions.map(r=>[r.id,r]));
    const index=new Map((config.sampleNames||[]).map((n,i)=>[n,i]));
    const local=/^url\(#([^\s()]+)\)$/;
    for(const node of [root,...root.querySelectorAll('*')]){
      if(node.id)node.id=prefix+node.id;
      for(const key of ['fill','stroke','clip-path','mask','href']){
        const value=node.getAttribute(key);if(!value)continue;
        const target=key==='href'?(/^#(.+)$/.exec(value)):local.exec(value);
        if(target)node.setAttribute(key,key==='href'?'#'+prefix+target[1]:'url(#'+prefix+target[1]+')');
      }
      const id=node.getAttribute('data-region'),r=regionLookup.get(id),sample=tpl.mapping?.[id];
      if(!r||!sample||!index.has(sample))continue;
      const i=index.get(sample),raw=config.values?.[i],mapped=config.transformed?.[i];
      node.setAttribute('data-sample',sample);node.setAttribute('data-sample-index',i);
      node.setAttribute('data-raw',Number.isFinite(raw)?raw:'NA');node.setAttribute('data-mapped',Number.isFinite(mapped)?mapped:'NA');
      const color=config.colors?.[i]??(typeof config.color==='function'?config.color(mapped,config.max):undefined);
      const param=tpl.paintModes?.[id];
      const paint=node.localName==='line'?'stroke':(param==='stroke'||param==='fill'?param:r.paint==='stroke'?'stroke':'fill');
      if(color&&solidColor(color)){
        node.setAttribute(paint,color);
        if(paint==='stroke'&&Number(effective(node,'stroke-width','1'))===0)node.setAttribute('stroke-width',1);
      }
    }
    return root;
  }
  function open({template=null,sampleNames=[],onApply}={}){
    const old=document.querySelector('dialog.tm-dialog');if(old){old.close();old.remove();}
    const names=Array.from(sampleNames), pickerColors=names.map((_,i)=>'hsl('+Math.round((i*137.5+128)%360)+' 48% 64%)');
    const dlg=document.createElement('dialog');dlg.className='tm-dialog';dlg.setAttribute('aria-labelledby','tm-title');
    dlg.innerHTML=`<div class="tm-head"><h2 id="tm-title">SVG 模板与区域映射</h2><button type="button" data-cmd="close" aria-label="关闭" class="tm-x">×</button></div>
      <div class="tm-filebar"><label>选择 SVG<input type="file" accept=".svg,image/svg+xml" data-el="file"></label><span data-el="filename">尚未选择文件</span></div>
      <p class="tm-alert" data-el="error" role="alert" hidden></p>
      <section class="tm-editor" data-el="editor" hidden>
        <div class="tm-mapbar"><label>分配到样本 <select data-el="sample"></select></label><label>着色 <select data-el="paint"><option value="auto">自动</option><option value="fill">填充</option><option value="stroke">描边</option></select></label><div class="tm-modes" role="group" aria-label="选择范围"><button type="button" data-cmd="regions" aria-pressed="true">单个区域</button><button type="button" data-cmd="groups" aria-pressed="false">组合</button></div><button type="button" data-cmd="auto" class="tm-auto">按名称匹配</button></div>
        <p class="tm-help">选择样本后，点击图形或右侧列表即可分配。一个样本可以对应多个区域。未分配的图形保留原色。</p>
        <div class="tm-panes"><div class="tm-graphic" data-el="graphic" aria-label="模板区域预览"></div>
          <section class="tm-side"><label class="tm-find">查找区域或组合<input data-el="search" type="search" placeholder="名称或原始 SVG ID"></label><div class="tm-list" data-el="list" aria-label="区域分配列表"></div></section></div>
        <div class="tm-summary"><span data-el="summary"></span><button type="button" data-cmd="undo" disabled>撤销上次分配</button></div>
        <p class="tm-fine" data-el="notes" hidden></p>
      </section><div class="tm-blank" data-el="blank">选择包含可编辑路径或形状的 SVG 文件。</div>
      <div class="tm-actions"><span role="status" data-el="status"></span><button type="button" data-cmd="cancel">取消</button><button type="button" data-cmd="apply" class="tm-primary" disabled>应用模板</button></div>`;
    document.body.append(dlg);
    const $=k=>dlg.querySelector('[data-el="'+k+'"]'),cmd=k=>dlg.querySelector('[data-cmd="'+k+'"]');
    const sampleSelect=$('sample'), graphic=$('graphic'), list=$('list'), error=$('error');
    for(const s of names)sampleSelect.add(new Option(s,s));sampleSelect.add(new Option('取消区域映射',''));
    let draft=template?reconcile(template,names):null, mode='regions', filter='', limit=90, request=0, focusID=null;
    const history=[];
    function notify(text){$('status').textContent=text;}
    function invalidateError(msg){error.hidden=!msg;error.textContent=msg||'';}
    function fresh(){
      return draft?cloneTemplate(draft,{...draft.mapping}):null;
    }
    function stage(tpl){
      history.length=0;focusID=null;limit=90;filter='';$('search').value='';mode='regions';
      draft=reconcile(tpl,names);sampleSelect.value=names[0]||'';
      paintAll();invalidateError(null);
      const mapped=draft.regions.filter(r=>draft.mapping[r.id]).length;
      notify(mapped?'已匹配 '+mapped+' 个区域。':'可以先保存模板，之后再分配样本。');
    }
    async function load(file){
      if(!file)return;
      const serial=++request;invalidateError(null);notify('正在读取 SVG…');cmd('apply').disabled=true;
      try{
        if(file.size>12*1024*1024)throw Error('请使用小于 12 MB 的矢量 SVG。');
        const str=await file.text();if(serial!==request||!dlg.isConnected)return;
        stage(build(str,file.name));
      }catch(e){if(serial===request){invalidateError(e.message);notify('');}}
      finally{if(serial===request&&dlg.isConnected)cmd('apply').disabled=!draft;}
    }
    function activeMembers(item){
      return mode==='groups'?item.ids:[item.id];
    }
    function assignedLabel(ids){
      const distinct=new Set(ids.map(id=>draft.mapping[id]||''));
      if(distinct.size>1)return '多种分配';
      return distinct.values().next().value||'未分配';
    }
    function assign(item){
      if(!draft||!item)return;
      const ids=activeMembers(item),sample=sampleSelect.value||null,paint=$('paint').value;
      const changes=ids.filter(id=>sample!==draft.mapping[id]||(sample&&paint!==(draft.paintModes[id]||'auto')));
      if(!changes.length){notify(item.label+' 已是当前分配。');return;}
      history.push(changes.map(id=>[id,Object.hasOwn(draft.mapping,id),draft.mapping[id],draft.paintModes[id]]));
      if(history.length>40)history.shift();
      const repaint=changes.some(id=>draft.paintModes[id]||paint!=='auto');
      changes.forEach(id=>{draft.mapping[id]=sample;if(sample&&paint!=='auto')draft.paintModes[id]=paint;else delete draft.paintModes[id];});focusID=item.id;
      if(repaint)paintGraphic();else updateAssigned(changes);paintList();updateSummary();notify((sample?'已分配给 '+sample:'已取消分配')+' · '+item.label);
    }
    function items(){
      return mode==='groups'?draft.groups:draft.regions;
    }
    function itemForShape(shape){
      const id=shape?.getAttribute('data-region');
      if(!id)return null;
      if(mode==='groups'){
        const owner=shape.closest('[data-group]');
        const g=draft.groups.find(g=>g.id===owner?.getAttribute('data-group'));
        return g||null;
      }
      return draft.regions.find(r=>r.id===id);
    }
    function highlight(id){
      graphic.querySelectorAll('.tm-hot').forEach(n=>n.classList.remove('tm-hot'));
      if(!id)return;
      const key=mode==='groups'?'data-group':'data-region';
      const n=graphic.querySelector('['+key+'="'+CSS.escape(id)+'"]');
      if(n)n.classList.add('tm-hot');
    }
    function paintList(){
      list.replaceChildren();if(!draft)return;
      const groupMode=mode==='groups',query=filter.toLocaleLowerCase();
      const all=items().filter(i=>!query||(i.label+' '+i.sourceId+' '+assignedLabel(activeMembers(i))).toLocaleLowerCase().includes(query));
      const fragment=document.createDocumentFragment();
      for(const item of all.slice(0,limit)){
        const btn=document.createElement('button');btn.type='button';btn.className='tm-item';btn.dataset.key=item.id;
        const label=document.createElement('span'), assigned=document.createElement('span');
        label.className='tm-item-name';label.textContent=item.label;label.title=item.sourceId||item.label;
        assigned.className='tm-item-value';assigned.textContent=assignedLabel(activeMembers(item));assigned.title=assigned.textContent;
        btn.append(label,assigned);if(groupMode){const count=document.createElement('small');count.textContent=item.ids.length+' 个区域';btn.append(count);}
        btn.onclick=()=>assign(item);btn.onmouseenter=()=>highlight(item.id);btn.onmouseleave=()=>highlight(focusID);
        btn.onfocus=()=>highlight(item.id);btn.onblur=()=>highlight(focusID);
        fragment.append(btn);
      }
      if(!all.length){
        const line=document.createElement('p');line.className='tm-no-results';line.textContent=groupMode?'没有匹配的组合。':'没有匹配的区域。';fragment.append(line);
      }else if(all.length>limit){
        const more=document.createElement('button');more.className='tm-more';more.type='button';more.textContent='显示更多（共 '+all.length+' 项）';
        more.onclick=()=>{limit+=150;paintList();};fragment.append(more);
      }
      list.append(fragment);
    }
    function updateSummary(){
      if(!draft)return;
      const used=draft.regions.filter(r=>draft.mapping[r.id]&&names.includes(draft.mapping[r.id]));
      $('summary').textContent='已映射 '+used.length+' / '+draft.regions.length+' 个区域 · 使用 '+(names.length-missing(draft,names).length)+' / '+names.length+' 个样本';
      cmd('undo').disabled=!history.length;
      $('notes').textContent=(draft.warnings||[]).join('。');$('notes').hidden=!$('notes').textContent;
      cmd('groups').disabled=!draft.groups.length;
      cmd('regions').setAttribute('aria-pressed',mode==='regions');cmd('groups').setAttribute('aria-pressed',mode==='groups');
      cmd('auto').disabled=!names.length;
    }
    function previewConfig(){return {sampleNames:names,values:names.map(()=>0),transformed:names.map(()=>0),colors:pickerColors};}
    function paintGraphic(){
      graphic.replaceChildren();if(!draft)return;
      const drawing=render(draft,previewConfig(),{prefix:'map'});
      drawing.setAttribute('class','tm-drawing');drawing.removeAttribute('width');drawing.removeAttribute('height');
      drawing.setAttribute('preserveAspectRatio','xMidYMid meet');graphic.append(drawing);highlight(focusID);
    }
    function updateAssigned(ids){
      // Restoring an unassigned shape may restore a referenced gradient or inherited paint.
      if(ids.some(id=>!draft.mapping[id])){paintGraphic();return;}
      const selected=new Set(ids),lookup=new Map(draft.regions.filter(r=>selected.has(r.id)).map(r=>[r.id,r]));
      graphic.querySelectorAll('[data-region]').forEach(n=>{
        const id=n.getAttribute('data-region'),r=lookup.get(id);if(!r)return;
        const s=draft.mapping[id],ix=names.indexOf(s);if(ix>=0){n.setAttribute(r.paint,pickerColors[ix]);n.setAttribute('data-sample',s);}
      });
      highlight(focusID);
    }
    function paintAll(){
      const ready=Boolean(draft);$('editor').hidden=!ready;$('blank').hidden=ready;cmd('apply').disabled=!ready;
      $('filename').textContent=draft?.name||'尚未选择文件';
      if(ready){paintGraphic();paintList();updateSummary();}
    }
    graphic.addEventListener('click',e=>{
      const target=e.target.closest('[data-region]');if(!target)return;
      const item=itemForShape(target);
      if(item)assign(item);else if(mode==='groups')notify('此区域属于独立图形，可切换到“单个区域”。');
    });
    graphic.addEventListener('pointerover',e=>{const item=itemForShape(e.target.closest('[data-region]'));highlight(item?.id||null);});
    graphic.addEventListener('pointerleave',()=>highlight(focusID));
    [$('blank'),graphic].forEach(drop=>{
      drop.addEventListener('dragover',e=>{e.preventDefault();drop.classList.add('tm-drop');});
      drop.addEventListener('dragleave',()=>drop.classList.remove('tm-drop'));
      drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('tm-drop');load(e.dataTransfer.files[0]);});
    });
    $('file').onchange=e=>{const f=e.target.files[0];e.target.value='';load(f);};
    $('search').oninput=e=>{filter=e.target.value;limit=90;paintList();};
    ['regions','groups'].forEach(k=>{cmd(k).onclick=()=>{mode=k;focusID=null;limit=90;paintList();highlight(null);updateSummary();};});
    cmd('auto').onclick=()=>{
      // Re-enable automatic matching of explicitly cleared regions only on this command.
      const old={...draft.mapping},kept=Object.fromEntries(Object.entries(old).filter(([,v])=>v));
      const matched=reconcile(cloneTemplate(draft,kept),names).mapping;
      const changed=draft.regions.filter(r=>(old[r.id]||null)!==(matched[r.id]||null));
      if(changed.length){
        history.push(changed.map(r=>[r.id,Object.hasOwn(old,r.id),old[r.id],draft.paintModes[r.id]]));
        for(const r of changed)draft.mapping[r.id]=matched[r.id];
        paintAll();
      }
      notify(changed.length?'已按区域或组合名称匹配 '+changed.length+' 个区域。':'没有发现新的同名区域或组合。');
    };
    cmd('undo').onclick=()=>{
      const prior=history.pop();if(!prior)return;
      for(const [id,existed,before,mode] of prior){if(existed)draft.mapping[id]=before;else delete draft.mapping[id];if(mode)draft.paintModes[id]=mode;else delete draft.paintModes[id];}
      paintAll();notify('已撤销上次分配。');
    };
    cmd('apply').onclick=()=>{if(!draft)return;const result=fresh();onApply?.(result);dlg.close();};
    cmd('close').onclick=cmd('cancel').onclick=()=>dlg.close();
    dlg.addEventListener('close',()=>{request++;dlg.remove();},{once:true});
    paintAll();dlg.showModal();return dlg;
  }
  window.EfpTemplate=Object.freeze({open,parse:build,render,reconcile,missing});
})();
