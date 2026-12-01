(() => {
  'use strict';
  const specs = [
    ['matrix','表达矩阵','TSV、TXT 或 CSV','.tsv,.txt,.csv'],
    ['template','SVG 模式图','含可填色的矢量区域','.svg'],
    ['code','SVG 颜色映射文件','样本名与 SVG 原色（HEX 或 RGB）','.tsv,.txt,.csv']
  ];
  window.openInputFiles = function({matrix,template,code,onApply}) {
    const dialog=document.createElement('dialog');
    dialog.className='files-dialog';dialog.setAttribute('aria-labelledby','files-title');
    dialog.innerHTML=`<div class="files-heading"><div><h2 id="files-title">输入文件</h2><p>可一次选择三个文件，也可单独更换其中一项。</p></div><button type="button" class="export-dismiss" data-close aria-label="关闭输入文件">×</button></div>
      <div class="files-body">${specs.map(([key,title,desc,accept])=>`<section class="file-row"><div><h3>${title}</h3><small>${desc}</small><div class="file-name" data-name="${key}"></div></div><label class="file-pick">选择文件<input type="file" data-file="${key}" aria-label="${title}" accept="${accept}"></label></section>`).join('')}
      <div class="file-options"><label>矩阵方向<select id="files-direction"><option value="auto">自动识别</option><option value="genes">基因在行</option><option value="samples">样本在行</option></select></label><label>表达量单位<select id="files-unit"><option>FPKM</option><option>TPM</option></select></label></div>
      <div class="files-advanced"><button type="button" data-advanced="matrix">矩阵预览 / 粘贴</button><button type="button" data-advanced="template">编辑区域映射</button></div>
      <p class="file-summary" role="status"></p></div><div class="files-footer"><button type="button" class="btn light" data-close>取消</button><button type="button" class="btn dark" data-apply>应用文件</button></div>`;
    document.body.append(dialog);
    const $=q=>dialog.querySelector(q);
    const draft={matrix,template,code},busy=new Set(),errors=new Map(),versions={};
    const dir=$('#files-direction'),unit=$('#files-unit'),apply=$('[data-apply]');
    let matrixInput=null,parsed=null,dirty=false;
    unit.value=matrix?.unit||'FPKM';
    function hints(){
      const samples=new Set((draft.code?.entries||[]).map(e=>e.sample));
      for(const r of [...(draft.template?.regions||[]),...(draft.template?.groups||[])]){if(r.sourceId)samples.add(r.sourceId);if(r.label)samples.add(r.label);}
      if(!samples.size)for(const name of matrix?.samples||[])samples.add(name);
      return {samples:[...samples],genes:matrix?.geneOrder||Object.keys(matrix?.genes||{})};
    }
    function update(convert=false){
      if(convert && parsed){
        try {draft.matrix={...window.EfpMatrix.convert(parsed,hints(),dir.value),unit:unit.value,source:matrixInput.source};errors.delete('matrix');}
        catch(e){draft.matrix=null;errors.set('matrix',e.message);}
      }
      const names=draft.matrix?.samples||[];
      const mapped=window.EfpTemplate.withColorCode(draft.template,draft.code,names);
      const linked=mapped?names.length-window.EfpTemplate.missing(mapped,names).length:0;
      const regions=mapped?Object.values(mapped.mapping).filter(Boolean).length:0;
      const filenames={matrix:matrixInput?.source||draft.matrix?.source,template:draft.template?.name,code:draft.code?.name};
      for(const [key] of specs)$(`[data-name="${key}"]`).textContent=busy.has(key)?'读取中…':filenames[key]||'尚未选择';
      const summary=$('.file-summary');summary.classList.toggle('invalid',errors.size>0);
      const overview=[];
      if(draft.matrix){overview.push(`${draft.matrix.geneOrder?.length||Object.keys(draft.matrix.genes).length} 个基因 · ${names.length} 个样本`);if(parsed)overview.push(draft.matrix.direction==='samples'?'样本在行':'基因在行');}
      if(mapped && names.length)overview.push(`已映射 ${linked} / ${names.length} 个样本 · ${regions} 个区域`);
      if(!mapped && names.length)overview.push('未选择 SVG，将按样本显示色块');
      if(!names.length && (draft.template||draft.code))overview.push('待导入表达矩阵');
      summary.textContent=[...errors.values(),...overview].join('　');summary.hidden=!summary.textContent;
      dir.disabled=!parsed;unit.disabled=!draft.matrix&&!parsed;
      $('[data-advanced="matrix"]').disabled=busy.size>0;
      $('[data-advanced="template"]').disabled=!draft.template||busy.size>0;
      apply.disabled=!dirty||!!errors.size||!!busy.size;
      return mapped;
    }
    for(const input of dialog.querySelectorAll('[data-file]'))input.onchange=async()=>{
      const file=input.files[0];if(!file)return;
      const key=input.dataset.file,version=versions[key]=(versions[key]||0)+1;
      busy.add(key);errors.delete(key);update();
      try{
        if(key==='template' && file.size>12*1024*1024)throw Error('SVG 请小于 12 MB。');
        if(key==='code' && file.size>4*1024*1024)throw Error('颜色映射文件请小于 4 MB。');
        const text=await file.text();if(version!==versions[key]||!dialog.open)return;
        if(key==='matrix'){matrixInput={source:file.name,text};parsed=null;draft.matrix=null;parsed=window.EfpMatrix.parse(text);}
        else if(key==='template')draft.template=window.EfpTemplate.parse(text,file.name);
        else draft.code=window.EfpColorCode.parse(text,file.name);
        dirty=true;
      }catch(e){if(version===versions[key])errors.set(key,e.message);}
      finally{if(version===versions[key]&&dialog.open){busy.delete(key);input.value='';update(true);}}
    };
    dir.onchange=()=>{dirty=true;update(true);};
    unit.onchange=()=>{dirty=true;if(draft.matrix)draft.matrix={...draft.matrix,unit:unit.value};update();};
    $('[data-advanced="matrix"]').onclick=()=>{
      const h=hints();window.openMatrixImport({sampleNames:h.samples,geneNames:h.genes,unit:unit.value,initialFile:matrixInput,
        onApply:next=>{draft.matrix=next;matrixInput=null;parsed=null;unit.value=next.unit;errors.delete('matrix');dirty=true;update();}});
    };
    $('[data-advanced="template"]').onclick=()=>window.EfpTemplate.open({template:update(),sampleNames:draft.matrix?.samples||[],onApply:next=>{
      draft.template=next;draft.code=next.colorCode||null;errors.delete('template');errors.delete('code');dirty=true;update(true);
    }});
    for(const b of dialog.querySelectorAll('[data-close]'))b.onclick=()=>dialog.close();
    apply.onclick=()=>{if(apply.disabled)return;const tpl=update();onApply({matrix:draft.matrix,template:tpl,code:draft.code});dialog.close();};
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});update();dialog.showModal();
  };
})();
