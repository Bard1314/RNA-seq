(() => {
  'use strict';
  const specs = [
    ['matrix','表达矩阵','TSV、TXT 或 CSV','.tsv,.txt,.csv'],
    ['template','SVG 模式图','含可填色的矢量区域','.svg'],
    ['code','SVG 颜色映射文件','样本名与 SVG 原色（HEX 或 RGB）','.tsv,.txt,.csv']
  ];
  const labels=Object.fromEntries(specs.map(([key,title])=>[key,title]));

  function node(tag,text,cls){
    const element=document.createElement(tag);
    if(text!=null)element.textContent=text;
    if(cls)element.className=cls;
    return element;
  }

  function previewTable(headers,rows,caption){
    const table=node('table');
    table.append(node('caption',caption));
    const heading=table.createTHead().insertRow();
    for(const text of headers){const th=node('th',text);th.scope='col';th.title=text;heading.append(th);}
    const body=table.createTBody();
    for(const row of rows){
      const tr=body.insertRow();
      row.forEach((value,i)=>{
        const cell=i===0?node('th'):node('td');
        if(!i)cell.scope='row';
        if(value instanceof Node)cell.append(value);else cell.textContent=value??'NA';
        cell.title=cell.textContent;tr.append(cell);
      });
    }
    const wrapper=node('div',null,'file-preview-table');
    wrapper.append(table);return wrapper;
  }

  function matrixPreview(matrix,parsed){
    if(!matrix){
      const cells=parsed.body.slice(0,5).map(r=>r.fields.slice(0,6));
      return previewTable([parsed.corner||'名称',...parsed.columns.slice(0,5)],cells,'原始文件预览 · 请检查数值或矩阵方向');
    }
    const genes=matrix.geneOrder||Object.keys(matrix.genes),shown=genes.slice(0,5);
    const samples=matrix.samples.slice(0,5);
    const rows=shown.map(g=>[g,...matrix.genes[g].slice(0,samples.length)]);
    const caption='表达量（'+matrix.unit+'） · 显示 '+shown.length+' / '+genes.length+' 个基因、'+samples.length+' / '+matrix.samples.length+' 个样本';
    return previewTable(['基因',...samples],rows,caption);
  }

  function templatePreview(template){
    const figure=node('figure',null,'file-preview-svg');
    figure.append(node('figcaption','SVG 原色 · '+template.regions.length+' 个可映射区域'));
    const drawing=window.EfpTemplate.render(template,{}, {originalPaint:true,prefix:'file-preview'});
    drawing.setAttribute('role','img');
    drawing.setAttribute('aria-label','SVG 模式图原色预览');
    figure.append(drawing);return figure;
  }

  function codePreview(code,template,matrix){
    const entries=code.entries.slice(0,6);
    const info=window.EfpColorCode.resolve({entries},template?.regions||[],matrix?.samples||[]);
    const rows=info.rows.map(row=>{
      const chip=node('span',null,'file-color-value');
      const swatch=node('i');
      swatch.style.backgroundColor=row.color;swatch.setAttribute('aria-hidden','true');
      chip.append(swatch,document.createTextNode(row.color));
      const sampleStatus=!matrix?'待载入矩阵':row.status==='ambiguous-sample'?'名称有歧义':row.sampleName?'已匹配':'未找到';
      return [row.sample,chip,sampleStatus,template?String(row.regionIds.length):'待载入 SVG'];
    });
    return previewTable(['样本','SVG 原色','矩阵样本','原色区域数'],rows,'颜色映射 · 显示 '+entries.length+' / '+code.entries.length+' 条');
  }

  // In the shared drop zone distinguish two text formats by their records. An
  // unquoted comma-separated RGB triplet can also be three expression values.
  async function fileKind(file){
    if(/\.svg$/i.test(file.name)||file.type==='image/svg+xml')return 'template';
    if(!/\.(?:txt|tsv|csv)$/i.test(file.name))throw Error('请选择 SVG、TXT、TSV 或 CSV 文件。');
    const peek=await file.slice(0,64*1024).text();
    const lines=peek.split(/\r\n|\r|\n/);
    if(file.size>64*1024)lines.pop();
    const sample=lines.filter(s=>s.trim()).slice(0,6).join('\n');
    let mapPossible=true,matrixPossible=true;
    try {window.EfpColorCode.parse(sample,file.name);}catch{mapPossible=false;}
    if(!mapPossible)return 'matrix';
    try{
      const grid=window.EfpMatrix.parse(sample);
      window.EfpMatrix.convert(grid,{samples:[],genes:[]},'auto');
    }catch{matrixPossible=false;}
    if(matrixPossible)throw Error('「'+file.name+'」同时符合矩阵和颜色表格式，请单独拖到对应文件栏。');
    return 'code';
  }

  window.openInputFiles = function({matrix,template,code,onApply}) {
    const dialog=document.createElement('dialog');
    dialog.className='files-dialog';dialog.setAttribute('aria-labelledby','files-title');
    dialog.innerHTML=`<div class="files-heading"><div><h2 id="files-title">输入文件</h2><p>拖入单个文件到对应栏，或一起拖入多个文件以自动识别。</p></div><button type="button" class="export-dismiss" data-close aria-label="关闭输入文件">×</button></div>
      <div class="files-body"><label class="files-drop-zone" data-drop="auto"><svg aria-hidden="true"><use href="#upload"/></svg><span>将文件拖到这里，或点击选择多个文件</span><input type="file" multiple data-bundle accept=".svg,.tsv,.txt,.csv" aria-label="选择多个输入文件"></label>
      ${specs.map(([key,title,desc,accept])=>`<section class="file-row" data-drop="${key}"><div><h3>${title}</h3><small>${desc}</small><div class="file-name" data-name="${key}"></div></div><label class="file-pick">选择文件<input type="file" data-file="${key}" aria-label="${title}" accept="${accept}"></label></section>`).join('')}
      <div class="file-options"><label>矩阵方向<select id="files-direction"><option value="auto">自动识别</option><option value="genes">基因在行</option><option value="samples">样本在行</option></select></label><label>表达量单位<select id="files-unit"><option>FPKM</option><option>TPM</option></select></label></div>
      <div class="files-advanced"><button type="button" data-advanced="matrix">矩阵预览 / 粘贴</button><button type="button" data-advanced="template">编辑区域映射</button></div>
      <section class="file-preview" aria-label="文件预览" hidden><div class="file-preview-nav" role="group" aria-label="切换文件预览">${[['matrix','表达矩阵'],['template','SVG 原图'],['code','颜色映射']].map(([key,label])=>`<button type="button" data-view="${key}">${label}</button>`).join('')}</div><div data-preview-content></div></section>
      <p class="file-summary" role="status"></p></div><div class="files-footer"><button type="button" class="btn light" data-close>取消</button><button type="button" class="btn dark" data-apply>应用文件</button></div>`;
    document.body.append(dialog);
    const $=q=>dialog.querySelector(q);
    const draft={matrix,template,code},errors=new Map();
    const dir=$('#files-direction'),unit=$('#files-unit'),apply=$('[data-apply]');
    let matrixInput=null,parsed=null,dirty=false,view='matrix',pending=0,busyKey='',queue=Promise.resolve();
    unit.value=matrix?.unit||'FPKM';
    function hints(){
      const samples=new Set((draft.code?.entries||[]).map(e=>e.sample));
      for(const r of [...(draft.template?.regions||[]),...(draft.template?.groups||[])]){if(r.sourceId)samples.add(r.sourceId);if(r.label)samples.add(r.label);}
      if(!samples.size)for(const name of matrix?.samples||[])samples.add(name);
      return {samples:[...samples],genes:matrix?.geneOrder||Object.keys(matrix?.genes||{})};
    }
    function showPreview(){
      const available={matrix:!!(draft.matrix||parsed),template:!!draft.template,code:!!draft.code};
      const content=$('[data-preview-content]');content.replaceChildren();
      if(!available[view])view=Object.keys(available).find(k=>available[k])||'matrix';
      $('.file-preview').hidden=!available[view];
      for(const b of dialog.querySelectorAll('[data-view]')){
        b.disabled=!available[b.dataset.view];b.setAttribute('aria-pressed',String(b.dataset.view===view));
      }
      if(!available[view])return;
      if(view==='matrix')content.append(matrixPreview(draft.matrix,parsed));
      else if(view==='template')content.append(templatePreview(draft.template));
      else content.append(codePreview(draft.code,draft.template,draft.matrix));
    }
    function update(convert=false){
      if(convert && parsed){
        try {draft.matrix={...window.EfpMatrix.convert(parsed,hints(),dir.value),unit:unit.value,source:matrixInput.source};errors.delete('conversion');}
        catch(e){draft.matrix=null;errors.set('conversion',e.message);}
      }
      const names=draft.matrix?.samples||[];
      let mapped=null;
      try {
        mapped=window.EfpTemplate.withColorCode(draft.template,draft.code,names);
        showPreview();
        errors.delete('preview');
      } catch(e) {
        $('[data-preview-content]').textContent='';
        errors.set('preview','无法生成映射预览，请重新选择文件。'+e.message);
      }
      const linked=mapped?names.length-window.EfpTemplate.missing(mapped,names).length:0;
      const regions=mapped?Object.values(mapped.mapping).filter(Boolean).length:0;
      const filenames={matrix:matrixInput?.source||draft.matrix?.source,template:draft.template?.name,code:draft.code?.name};
      for(const [key] of specs)$(`[data-name="${key}"]`).textContent=busyKey===key?'读取中…':filenames[key]||'尚未选择';
      const summary=$('.file-summary');summary.classList.toggle('invalid',errors.size>0);
      const overview=[];
      if(draft.matrix){overview.push(`${draft.matrix.geneOrder?.length||Object.keys(draft.matrix.genes).length} 个基因 · ${names.length} 个样本`);if(parsed)overview.push(draft.matrix.direction==='samples'?'样本在行':'基因在行');}
      if(mapped && names.length)overview.push(`已映射 ${linked} / ${names.length} 个样本 · ${regions} 个区域`);
      if(!draft.template && names.length)overview.push('未选择 SVG，将按样本显示色块');
      if(!names.length && (draft.template||draft.code))overview.push('待导入表达矩阵');
      summary.textContent=[...errors.values(),...(pending?['正在读取文件…']:overview)].join('　');summary.hidden=!summary.textContent;
      dir.disabled=!parsed||pending>0;unit.disabled=pending>0||(!draft.matrix&&!parsed);
      $('[data-advanced="matrix"]').disabled=pending>0;
      $('[data-advanced="template"]').disabled=!mapped||pending>0;
      apply.disabled=!dirty||!!errors.size||pending>0;
      return mapped;
    }
    function stageFiles(candidates,forcedKey){
      const files=Array.from(candidates);
      if(!files.length)return;
      pending++;
      async function load(){
        if(!dialog.open)return;
        let errorKey=forcedKey||'drop';
        const staged=new Map();
        try{
          errors.delete('drop');busyKey=forcedKey||'';update();
          if(files.length>3)throw Error('每次可选择一个矩阵、一张 SVG 和一份颜色映射表。');
          for(const file of files){
            errorKey=forcedKey||'drop';
            const key=forcedKey||await fileKind(file);
            if(staged.has(key)){
              errorKey='drop';
              throw Error('有多个文件被识别为「'+labels[key]+'」，请分别拖到对应的文件栏。');
            }
            errorKey=key;
            if(key==='template'&&file.size>12*1024*1024)throw Error('SVG 请小于 12 MB。');
            if(key==='code'&&file.size>4*1024*1024)throw Error('颜色映射文件请小于 4 MB。');
            const text=await file.text();
            if(!dialog.open)return;
            if(key==='matrix')staged.set(key,{parsed:window.EfpMatrix.parse(text),input:{source:file.name,text}});
            else if(key==='template')staged.set(key,window.EfpTemplate.parse(text,file.name));
            else staged.set(key,window.EfpColorCode.parse(text,file.name));
          }
          for(const [key,value] of staged){
            errors.delete(key);
            if(key==='matrix'){parsed=value.parsed;matrixInput=value.input;}
            else draft[key]=value;
          }
          view=staged.has('matrix')?'matrix':staged.keys().next().value;dirty=true;
        }catch(e){
          if(dialog.open)errors.set(errorKey,(files.length>1?'本批文件未应用。':'文件未更换。')+e.message);
          staged.clear();
        }finally{
          pending--;busyKey='';
          if(dialog.open)update(staged.size>0);
        }
      }
      apply.disabled=true;queue=queue.then(load,load);
    }
    for(const input of dialog.querySelectorAll('input[type="file"]')){
      input.onchange=()=>{stageFiles(input.files,input.dataset.file);input.value='';};
    }
    const isFileDrag=e=>Array.from(e.dataTransfer?.types||[]).includes('Files');
    function clearHover(){dialog.querySelector('[data-hover]')?.removeAttribute('data-hover');}
    dialog.addEventListener('dragover',e=>{
      if(!isFileDrag(e))return;
      e.preventDefault();e.dataTransfer.dropEffect='copy';
      const target=e.target.closest('[data-drop]')||$('[data-drop="auto"]');
      if(!target.hasAttribute('data-hover')){clearHover();target.setAttribute('data-hover','');}
    });
    dialog.addEventListener('dragleave',e=>{if(!dialog.contains(e.relatedTarget))clearHover();});
    dialog.addEventListener('drop',e=>{
      if(!isFileDrag(e))return;
      e.preventDefault();clearHover();
      const files=e.dataTransfer.files,key=e.target.closest('[data-drop]')?.dataset.drop;
      stageFiles(files,files.length===1&&key!=='auto'?key:null);
    });
    for(const b of dialog.querySelectorAll('[data-view]'))b.onclick=()=>{view=b.dataset.view;update();};
    dir.onchange=()=>{dirty=true;view='matrix';update(true);};
    unit.onchange=()=>{dirty=true;if(draft.matrix)draft.matrix={...draft.matrix,unit:unit.value};view='matrix';update();};
    $('[data-advanced="matrix"]').onclick=()=>{
      const h=hints();window.openMatrixImport({sampleNames:h.samples,geneNames:h.genes,unit:unit.value,initialFile:matrixInput,
        onApply:next=>{draft.matrix=next;matrixInput=null;parsed=null;unit.value=next.unit;errors.delete('matrix');errors.delete('drop');errors.delete('conversion');dirty=true;view='matrix';update();}});
    };
    $('[data-advanced="template"]').onclick=()=>window.EfpTemplate.open({template:update(),sampleNames:draft.matrix?.samples||[],onApply:next=>{
      draft.template=next;draft.code=next.colorCode||null;errors.delete('template');errors.delete('code');errors.delete('drop');dirty=true;view='template';update(true);
    }});
    for(const b of dialog.querySelectorAll('[data-close]'))b.onclick=()=>dialog.close();
    apply.onclick=()=>{
      if(apply.disabled)return;
      const tpl=update();
      if(apply.disabled)return;
      onApply({matrix:draft.matrix,template:tpl,code:draft.code});dialog.close();
    };
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});update();dialog.showModal();
  };
})();
