(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  let colorCode=null, singlePercent=100, platePercent=100, mainSizeControl;
  const defaults = ['#0571B0','#92C5DE','#F7F7F7','#F4A582','#CA0020'];
  const missingColor = '#ACB4B1';
  const pageSize = 12;
  const fmt = value => Number.isFinite(value) ? String(Number(value.toPrecision(5))) : 'NA';
  const logValue = value => Number.isFinite(value) ? Math.log1p(value)/Math.LN2 : null;
  let matrix, geneNames=[], filtered=[], current='', picked=-1, page=0, chosenTemplate=null, activeTemplate=null, palette=defaults.slice(), channels, db;

  const storeName='workspace';
  function openStorage() {
    return new Promise((resolve,reject) => {
      const req=indexedDB.open('rice-pistil-efp-studio',1);
      req.onupgradeneeded=()=>req.result.createObjectStore(storeName);
      req.onsuccess=()=>{db=req.result;db.onversionchange=()=>db.close();resolve();};
      req.onerror=()=>reject(req.error);
      req.onblocked=()=>reject(new Error('本地存储暂时不可用'));
    });
  }
  function read(key) {
    return new Promise((resolve,reject)=>{
      const req=db.transaction(storeName).objectStore(storeName).get(key);
      req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    });
  }
  function save(key,value) {
    if(!db)return;
    try{
      const tx=db.transaction(storeName,'readwrite');
      const store=tx.objectStore(storeName);
      if(value==null)store.delete(key);else store.put(value,key);
      tx.onabort=()=>{ $('storage-status').textContent='本地保存未完成，当前标签页仍可使用'; };
    }catch{ $('storage-status').textContent='本地保存未完成，当前标签页仍可使用'; }
  }
  function storeSettings(){save('options',{palette,transform:$('transform').value,scope:$('scope').value,singlePercent,platePercent});}
  function updatePalette(colors){
    palette=colors.slice();
    channels=palette.map(hex=>[1,3,5].map(pos=>parseInt(hex.slice(pos,pos+2),16)));
    document.documentElement.style.setProperty('--palette','linear-gradient(to right,'+palette.join(',')+')');
  }
  function getColor(value,min,max){
    if(!Number.isFinite(value)) return missingColor;
    const p=window.EFPNormalization.fraction(value,min,max)*(palette.length-1);
    const k=Math.min(Math.floor(p),palette.length-2), f=p-k;
    return '#'+channels[k].map((c,i)=>Math.round(c+(channels[k+1][i]-c)*f).toString(16).padStart(2,'0')).join('');
  }
  function refreshTemplate(){
    const resolved=window.EfpStudioTemplate.resolve(chosenTemplate,matrix.samples);
    activeTemplate=resolved.template;
    $('template-name').textContent=activeTemplate.name;
    const missing=activeTemplate ? window.EfpTemplate.missing(activeTemplate,matrix.samples) : [];
    const linked=matrix.samples.length-missing.length;
    const key=activeTemplate?.colorCode;
    const report=key ? window.EfpTemplate.colorCoverage(activeTemplate,matrix.samples) : null;
    const detail=report ? '颜色表 '+key.name+' · 匹配 '+report.matchedRegions+' 个区域' : '';
    $('mapping-status').textContent=detail ? detail+' · 已映射 '+linked+' / '+matrix.samples.length+' 个样本' :
      resolved.kind==='grid' ? '按样本显示色块，可换成你的 SVG' :
      (missing.length ? '已映射 '+linked+' / '+matrix.samples.length+' 个样本' : '已映射全部 '+matrix.samples.length+' 个样本');
    $('mapping-status').title=[detail,missing.length?'未映射样本：'+missing.join('、'):''].filter(Boolean).join('。');
    let notice='';
    if(linked===0){
      notice=key ? '尚无区域对应当前矩阵样本。请在「输入文件」核对样本名与 SVG 原色，或更换对应文件。'
        : '尚未建立区域对应关系。请导入颜色对照表，或在「输入文件」的「编辑区域映射」中逐个指定样本。';
      notice+=' 图中显示的是模板原色。';
    }else if(missing.length){
      notice='有 '+missing.length+' 个矩阵样本尚未映射。已分配区域按表达量着色，其余区域保留模板原色。';
    }else if(report && !report.matchedRegions){
      notice='颜色表与当前文件没有可用匹配。已分配的区域使用手动映射，可在「输入文件」中核对。';
    }
    $('mapping-notice').textContent=notice;
    $('mapping-notice').hidden=!notice;
    $('export-svg').disabled=$('batch-btn').disabled=linked===0;
  }
  function normalizationNote(c){
    const target=c.scope==='sample'?'在每个样本内比较不同基因':c.scope==='gene'?'在每个基因内比较不同样本':'在整个矩阵中比较基因和样本';
    if(c.method==='none') return c.mode==='gene'?'各基因以自身最大值为色标上限，适合看同一基因的样本差异。':'全部基因和样本共用一个色标，可直接对照不同基因的表达量。';
    const method=c.method==='minmax'?'按最小值和最大值缩放到 0–1':'按均值和总体标准差计算 Z-score，中间色表示 0';
    return target+'。'+method+'。缺失值不参与计算，组内数值相同时记为 0。';
  }
  function useMatrix(next){
    matrix=next;
    $('workspace').hidden=!next;$('dataset-info').hidden=!next;$('empty-workspace').hidden=!!next;
    $('template-info').hidden=!next&&!chosenTemplate&&!colorCode;
    if(!next){
      $('template-name').textContent=chosenTemplate?.name||'尚未选择';
      $('mapping-status').textContent=colorCode?'颜色映射文件 · '+colorCode.name:'';
      $('batch-btn').disabled=true;
      $('empty-title').textContent=chosenTemplate||colorCode?'等待表达矩阵':'工作区为空';
      return;
    }

    geneNames=next.geneOrder||Object.keys(next.genes);
    current=geneNames[0];
    refreshTemplate();
    picked=-1;page=0;$('gene-search').value='';
    $('source-label').textContent=matrix.source;$('source-label').title=matrix.source;
    $('dataset-count').textContent=geneNames.length.toLocaleString()+' 个基因 · '+matrix.samples.length+' 个样本';
    $('dataset-unit').textContent=matrix.unit;
    $('transform').options[0].textContent='log₂('+matrix.unit+' + 1)';
    $('transform').options[1].textContent='原始 '+matrix.unit;
    $('raw-header').textContent=matrix.unit;
    filterGenes();render();
  }
  function configForGene(gene){
    const engine=window.EFPNormalization.prepare(matrix,$('transform').value,$('scope').value);
    const base=engine.forGene(gene);
    return {...base,gene,sampleNames:matrix.samples,sizePercent:singlePercent,
      template:activeTemplate,templateName:activeTemplate.name,unitLabel:base.scaleLabel,
      palette,format:fmt,color:value=>getColor(value,base.min,base.max),
      selectSample,matrixName:matrix.source,unit:matrix.unit};
  }
  function spark(values){
    const svgNS='http://www.w3.org/2000/svg', el=document.createElementNS(svgNS,'svg');
    el.setAttribute('viewBox','0 0 46 17');el.setAttribute('aria-hidden','true');
    const mapped=values.map(logValue), defined=mapped.filter(Number.isFinite);
    if(!defined.length)return el;
    const lo=defined.reduce((a,v)=>Math.min(a,v),Infinity),hi=defined.reduce((a,v)=>Math.max(a,v),-Infinity);
    let group=[];
    function draw(){
      if(!group.length)return;
      const l=document.createElementNS(svgNS,'polyline');l.setAttribute('points',group.length===1?group[0]+' '+group[0]:group.join(' '));el.append(l);group=[];
    }
    mapped.forEach((v,i)=>{
      if(v===null){draw();return;}
      const y=hi===lo?8.5:15-(v-lo)/(hi-lo)*13;
      group.push((1+i*44/Math.max(1,mapped.length-1)).toFixed(1)+','+y.toFixed(2));
    });
    draw();return el;
  }
  function filterGenes(){
    const q=$('gene-search').value.trim().toLowerCase();
    filtered=q?geneNames.filter(name=>name.toLowerCase().includes(q)):geneNames;
    page=0;geneList();
  }
  function geneList(){
    const list=$('gene-list');list.replaceChildren();
    $('gene-count').textContent=filtered.length.toLocaleString();
    $('no-results').hidden=!!filtered.length;
    for(const gene of filtered.slice(page*pageSize,(page+1)*pageSize)){
      const b=document.createElement('button');b.type='button';b.className='gene-button';b.dataset.gene=gene;
      const s=document.createElement('span');s.textContent=gene;b.append(s,spark(matrix.genes[gene]));
      b.title=gene;b.setAttribute('aria-pressed',String(gene===current));
      b.onclick=()=>{current=gene;picked=-1;
        for(const x of list.children)x.setAttribute('aria-pressed',String(x.dataset.gene===gene));render();};
      list.append(b);
    }
    const pages=Math.ceil(filtered.length/pageSize);
    $('pager').hidden=pages<=1;$('prev').disabled=page===0;$('next').disabled=page>=pages-1;
    $('page-num').textContent=(page+1)+' / '+pages;
  }
  function selectSample(index){
    picked=index;
    Array.from($('value-table').tBodies[0].rows).forEach((row,i)=>{row.dataset.picked=String(i===index);});
    window.markPistilSample(index);
  }
  function render(){
    const c=configForGene(current);
    $('gene-title').textContent=current;
    const measured = c.values.filter(Number.isFinite);
    const maxValue=measured.length?measured.reduce((a,v)=>Math.max(a,v),-Infinity):null;
    let peak='全部样本未测';
    if(measured.length){
      const peaks=c.sampleNames.filter((_,i)=>c.values[i]===maxValue);
      peak=peaks.length===measured.length&&peaks.length>1?'已测样本数值相同 · '+fmt(maxValue)+' '+matrix.unit:'最高 '+peaks.join(' / ')+' · '+fmt(maxValue)+' '+matrix.unit;
    }
    $('peak').textContent=peak;
    window.drawPistilFigure(c);
    $('legend-title').textContent=c.scaleLabel;
    $('legend-scope').textContent=c.scopeLabel;
    $('normalization-note').textContent=normalizationNote(c);
    $('log-header').textContent=c.method==='none' ? c.inputLabel+'（映射）' : c.scaleLabel+'（映射）';
    const ramp=document.querySelector('.scale-ramp');
    ramp.style.background=c.max>c.min?'var(--palette)':palette[0];
    $('legend-ticks').replaceChildren();
    for(const fraction of c.max>c.min?[0,.25,.5,.75,1]:[0]){
      const tick=document.createElement('span');
      tick.textContent=String(Number((c.min+fraction*(c.max-c.min)).toPrecision(4)));
      $('legend-ticks').append(tick);
    }
    $('na-key').hidden=measured.length===c.values.length;
    const tbody=$('value-table').tBodies[0];tbody.replaceChildren();
    c.values.forEach((value,i)=>{
      const row=tbody.insertRow();row.dataset.sample=c.sampleNames[i];
      const name=row.insertCell(), sw=document.createElement('i'), color=c.color(c.transformed[i]);
      sw.className='swatch';sw.style.background=color;name.append(sw,document.createTextNode(c.sampleNames[i]));
      row.insertCell().textContent=Number.isFinite(value)?String(value):'NA';
      const tr=row.insertCell();tr.textContent=fmt(c.transformed[i]);
      if(Number.isFinite(value))tr.title=c.inputLabel+' = '+c.inputValues[i]+' · 映射值 = '+c.transformed[i];
      const cell=row.insertCell();const track=document.createElement('div');track.className='measure';
      if(Number.isFinite(value)){
        const pct=100*window.EFPNormalization.fraction(c.transformed[i],c.min,c.max);
        const bar=document.createElement('b');bar.style.width=pct+'%';bar.style.background=color;track.append(bar);track.title=fmt(pct)+'%';
        cell.append(track);
      }else{cell.textContent='—';}
      row.onclick=()=>selectSample(i);
    });
    selectSample(picked);
  }
  function bind(){
    $('gene-search').oninput=filterGenes;
    $('gene-search').onkeydown=e=>{
      const first=$('gene-list').querySelector('button');if(!first)return;
      if(e.key==='Enter'){first.click();e.preventDefault();}
      if(e.key==='ArrowDown'){first.focus();e.preventDefault();}
    };
    $('prev').onclick=()=>{if(page>0){page--;geneList();}};
    $('next').onclick=()=>{if((page+1)*pageSize<filtered.length){page++;geneList();}};
    for(const id of ['transform','scope'])$(id).onchange=()=>{render();storeSettings();};
    $('palette-btn').onclick=()=>{
      const {min,max}=configForGene(current);
      window.openPaletteEditor({
        palette,lowLabel:fmt(min),centerLabel:fmt(min+(max-min)/2),highLabel:fmt(max),
        onApply:colors=>{updatePalette(colors);render();storeSettings();}
      });
    };
    $('import-btn').onclick=()=>window.openInputFiles({matrix,template:chosenTemplate,code:colorCode,onApply:next=>{
      const keepGene=matrix===next.matrix?current:null;
      chosenTemplate=next.template;colorCode=next.code;
      useMatrix(next.matrix);
      if(keepGene && geneNames.includes(keepGene)){current=keepGene;geneList();render();}
      if(db){
        try{
          const tx=db.transaction(storeName,'readwrite'),store=tx.objectStore(storeName);
          for(const [key,value] of [['matrix',next.matrix],['template',chosenTemplate],['colorCode',colorCode]]){
            if(value==null)store.delete(key);else store.put(value,key);
          }
          tx.onabort=()=>{$('storage-status').textContent='文件已载入，本次更改未保存到浏览器';};
        }catch{$('storage-status').textContent='文件已载入，本次更改未保存到浏览器';}
      }
    }});
    function setSingle(percent){
      singlePercent=percent;mainSizeControl.set(percent);
      const viewport=$('figure-stage').parentElement;
      viewport.style.setProperty('--figure-ratio',String(percent/100));
      viewport.dataset.scaled=String(percent!==100);
    }
    mainSizeControl=window.EfpSize.control($('single-size'),'单图大小',percent=>{setSingle(percent);storeSettings();});
    setSingle(singlePercent);
    const openExport = single => window.openExpressionExport({
      single,current,names:geneNames,configForGene,source:matrix.source,sampleCount:matrix.samples.length,
      percent:single?singlePercent:platePercent,onSize:percent=>{
        if(single)setSingle(percent);else platePercent=percent;
        storeSettings();
      }
    });
    $('export-svg').onclick=()=>openExport(true);
    $('batch-btn').onclick=()=>openExport(false);
  }
  async function init(){
    let saved,options;
    try{
      await openStorage();[saved,options,chosenTemplate,colorCode]=await Promise.all([read('matrix'),read('options'),read('template'),read('colorCode')]);
      colorCode=colorCode||chosenTemplate?.colorCode||null;
      $('storage-status').textContent='数据、模式图与配色仅保存在当前浏览器';
    }catch{$('storage-status').textContent='数据与配色仅在本次页面中使用';}
    const custom=options?.palette;
    updatePalette(Array.isArray(custom)&&custom.length===5&&custom.every(v=>/^#[a-f0-9]{6}$/i.test(v))?custom:defaults);
    if(['raw','log'].includes(options?.transform))$('transform').value=options.transform;
    if(Array.from($('scope').options).some(o=>o.value===options?.scope))$('scope').value=options.scope;
    singlePercent=window.EfpSize.validate(options?.singlePercent);platePercent=window.EfpSize.validate(options?.platePercent);
    useMatrix(saved?.genes&&saved.samples?.length?saved:null);
    bind();
  }
  init();
})();
