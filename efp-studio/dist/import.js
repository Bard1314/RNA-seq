(() => {
  'use strict';
  const numberPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  const missingPattern = /^(?:NA|N\/A)$/i;
  const dialogId = 'matrix-import-dialog';
  let activeDialog;

  // Use the header only. A comma in a quoted sample label is not a separator.
  function delimiterFor(text) {
    let quoted = false;
    let commas = 0;
    let tabs = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') {
        if (quoted && text[i + 1] === '"') i++;
        else quoted = !quoted;
      } else if (!quoted) {
        if (c === '\r' || c === '\n') break;
        if (c === '\t') tabs++;
        if (c === ',') commas++;
      }
    }
    if (!commas && !tabs) throw Error('表头应使用制表符或逗号分隔列。');
    return tabs ? '\t' : ',';
  }

  function readRows(raw) {
    const text = String(raw).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/^(?:[ ]*\n)+/,'');
    if (!text.trim()) throw Error('矩阵为空。');
    const delimiter = delimiterFor(text);
    const rows = [];
    let row = [], field = '', state = 'plain', line = 1, rowLine = 1;
    function endRow() {
      // Ignore genuinely blank lines but retain explicit columns of missing values.
      if (row.length || field.trim() || state === 'closed') {
        row.push(field.trim());
        rows.push({ fields: row, line: rowLine });
      }
      row = [];
      field = '';
      state = 'plain';
    }
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (state === 'quoted') {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else state = 'closed';
        } else {
          field += c;
          if (c === '\n') line++;
        }
      } else if (c === delimiter) {
        row.push(field.trim());
        field = '';
        state = 'plain';
      } else if (c === '\n') {
        endRow();
        rowLine = ++line;
      } else if (state === 'closed') {
        if (c !== ' ' && c !== '\t') throw Error('第 ' + line + ' 行的引号后出现了多余内容。');
      } else if (c === '"') {
        if (field.trim()) throw Error('第 ' + line + ' 行的引号位置有误。');
        field = '';
        state = 'quoted';
      } else field += c;
    }
    if (state === 'quoted') throw Error('第 ' + rowLine + ' 行的引号未闭合。');
    endRow();
    return rows;
  }

  function readMatrix(text) {
    const rows = readRows(text);
    if (rows.length < 2) throw Error('至少需要一行表头和一行数据。');
    const header = rows[0].fields, columns = header.slice(1);
    if (!columns.length) throw Error('至少需要一个数值列。');
    const colNames = new Set();
    columns.forEach((name, i) => {
      if (!name) throw Error('第 ' + (i+2) + ' 列缺少名称。');
      if (colNames.has(name)) throw Error('列名「' + name + '」重复。请为每列使用唯一名称。');
      colNames.add(name);
    });
    const body = rows.slice(1);
    const rowNames = new Set();
    for (const row of body) {
      if (row.fields.length !== header.length)
        throw Error('第 ' + row.line + ' 行有 ' + row.fields.length + ' 列，表头有 ' + header.length + ' 列。');
      const name = row.fields[0];
      if (!name) throw Error('第 ' + row.line + ' 行缺少名称。');
      if (rowNames.has(name)) throw Error('第 ' + row.line + ' 行的名称「' + name + '」重复。');
      rowNames.add(name);
    }
    return { corner:header[0], columns, rowNames:Array.from(rowNames), body };
  }

  const columnKey = name => String(name).toLowerCase().replace(/[\s_.-]+/g,'');
  const isAnnotation = name => /^(?:description|annotation|annotations|genedescription|geneannotation|genename|genesymbol|biotype|genebiotype|chromosome|chrom|chr|strand|sampledescription|note|notes|注释|描述|基因描述|基因注释|备注|染色体)$/i.test(columnKey(name));
  function detectDirection(parsed, knownSampleNames, knownGeneNames) {
    const corner = columnKey(parsed.corner);
    if (/^(?:gene|genes|geneid|geneids|genename|genesymbol|基因|基因id|基因名称|基因编号|转录本|transcriptid)$/.test(corner))
      return {mode:'genes',reason:'首列表头标为基因'};
    if (/^(?:sample|samples|sampleid|samplename|sampleidentifier|tissue|stage|样本|样品|样本名称|样本编号|样本id|组织|时期)$/.test(corner))
      return {mode:'samples',reason:'首列表头标为样本'};
    const known = new Set(knownSampleNames.map(n => String(n).trim().toLowerCase()).filter(Boolean));
    const count = names => names.reduce((acc,n) => acc+Number(known.has(n.toLowerCase())),0);
    const inRows = count(parsed.rowNames), inColumns = count(parsed.columns);
    if (inRows !== inColumns)
      return {mode:inRows>inColumns?'samples':'genes',reason:'识别到 ' + Math.max(inRows,inColumns) + ' 个已知样本名'};
    const knownGenes=new Set(knownGeneNames.map(n=>String(n).trim().toLowerCase()));
    const geneEvidence=names=>names.reduce((acc,n)=>acc+Number(knownGenes.has(n.toLowerCase()) || /^(?:LOC_Os\d{2}g\d{4,}|Os\d{2}g\d{5,}|AT[1-5CM]G\d{5}|ENS[A-Z]*G\d{6,})(?:\.\d+)?$/i.test(n)),0);
    const rowGenes=geneEvidence(parsed.rowNames), colGenes=geneEvidence(parsed.columns);
    if (rowGenes!==colGenes)
      return {mode:rowGenes>colGenes?'genes':'samples',reason:'识别到 '+Math.max(rowGenes,colGenes)+' 个基因名或基因编号'};
    return {mode:'genes',reason:'方向不明确，默认按基因在行读取；可手动切换'};
  }

  function axis(names) {
    return {names, order:names.map((_,i)=>i),
      selected:new Set(names.map((n,i)=>isAnnotation(n)?-1:i).filter(i=>i!==-1)), query:'',page:0};
  }
  function selectedOrder(axis) {
    return axis.order.filter(i=>axis.selected.has(i));
  }

  function mappedData(matrix, mode, sampleAxis, geneAxis) {
    const sampleIndices=selectedOrder(sampleAxis), geneIndices=selectedOrder(geneAxis);
    if (!sampleIndices.length) throw Error('请至少选择一个样本。');
    if (!geneIndices.length) throw Error('至少需要一个基因。请检查基因列选择及矩阵方向。');
    const genes = Object.create(null);
    let missing = 0;
    for (const geneIndex of geneIndices) {
      const gene = geneAxis.names[geneIndex];
      genes[gene] = sampleIndices.map(sampleIndex => {
        const rowIndex=mode==='genes'?geneIndex:sampleIndex;
        const colIndex=mode==='genes'?sampleIndex:geneIndex;
        const row=matrix.body[rowIndex], s=row.fields[colIndex+1];
        if (!s || missingPattern.test(s)) { missing++; return null; }
        const n = Number(s);
        if (!numberPattern.test(s) || !Number.isFinite(n) || n < 0)
          throw Error('第 '+row.line+' 行 · '+matrix.columns[colIndex]+' 列中的「'+s+'」无效。请输入非负有限数值或 NA；若为注释，可取消勾选该列。');
        return n;
      });
    }
    return {genes, geneOrder:geneIndices.map(i=>geneAxis.names[i]),
      samples:sampleIndices.map(i=>sampleAxis.names[i]), missing};
  }

  function exampleText(example, direction) {
    if (!example?.samples || !example?.genes) {
      const text=typeof example==='string'?example:example?.tsv;
      if (typeof text!=='string') return '';
      if (direction!=='samples') return text;
      const grid=readMatrix(text);
      const sampleAxis=axis(grid.columns),geneAxis=axis(grid.rowNames);
      example=mappedData(grid,'genes',sampleAxis,geneAxis);
    }
    const {samples,genes}=example;
    const escape = value => {
      const s = value == null ? 'NA' : String(value);
      return /[\t\n\r"]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const geneOrder = example.geneOrder || (genes instanceof Map ? Array.from(genes.keys()) : Object.keys(genes));
    const values = name => genes instanceof Map ? genes.get(name) : genes[name];
    const records=direction==='samples' ? [['sample', ...geneOrder],
      ...samples.map((s,i) => [s,...geneOrder.map(g => values(g)[i])])] :
      [['gene', ...samples], ...geneOrder.map(g => [g,...values(g)])];
    return records.map(row=>row.map(escape).join('\t')).join('\r\n')+'\r\n';
  }
  function saveExample(direction) {
    const text = exampleText(window.EFP_EXAMPLE, direction);
    if (!text) return;
    const url = URL.createObjectURL(new Blob(['\uFEFF', text], {type:'text/tab-separated-values;charset=utf-8'}));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = direction==='samples'?'pistil_samples_in_rows.tsv':'pistil_genes_in_rows.tsv';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  }

  function node(tag, cls, content) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (content != null) e.textContent = content;
    return e;
  }

  function axisMarkup(id,title,sample) {
    return `<details id="${id}" class="mi-axis"><summary>${title} <span class="mi-selection-count"></span></summary>
      <div class="mi-axis-content"><p class="mi-axis-help">${sample?'默认沿用矩阵顺序。取消勾选可跳过样本或注释列；箭头可调整顺序。':'取消勾选描述、批次等注释列，仅保留基因表达列。'}</p>
      <div class="mi-axis-tools"><input aria-label="筛选${title}" class="mi-axis-search" type="search" placeholder="筛选名称"><button type="button" class="mi-all">全选匹配项</button><button type="button" class="mi-clear">取消匹配项</button></div>
      <div class="mi-axis-list"></div><div class="mi-pages"><button class="mi-prev" type="button">上一页</button><span class="mi-page-info"></span><button class="mi-next" type="button">下一页</button></div></div></details>`;
  }

  window.openMatrixImport = function openMatrixImport({ sampleNames = [], unit: initialUnit = 'FPKM', geneNames = [], onApply } = {}) {
    if (activeDialog?.isConnected) { activeDialog.focus(); return; }
    if (typeof onApply !== 'function') return;
    const focusTarget = document.activeElement;
    const dialog = node('dialog', 'mi-dialog');
    activeDialog = dialog;
    dialog.id = dialogId;
    dialog.setAttribute('aria-labelledby','mi-title');
    dialog.innerHTML = `
      <header class="mi-head"><h2 id="mi-title">导入表达矩阵</h2><button type="button" class="mi-close" aria-label="关闭">×</button></header>
      <div class="mi-body">
        <div class="mi-intro"><p>首行和首列填写名称，数值区填写表达量。空单元格或 NA 表示缺失。</p></div>
        <div class="mi-examples"><span>下载示例</span><button type="button" class="mi-link mi-example" data-direction="genes">基因在行</button><button type="button" class="mi-link mi-example" data-direction="samples">样本在行</button></div>
        <div class="mi-tabs" role="group" aria-label="导入方式">
          <button type="button" data-mode="file" aria-pressed="true">选择文件</button>
          <button type="button" data-mode="paste" aria-pressed="false">粘贴矩阵</button>
        </div>
        <div class="mi-file-panel"><label class="mi-file-label">本地文件 <small>TSV、TXT 或 CSV</small><input class="mi-file" type="file" accept=".tsv,.txt,.csv,text/csv,text/plain,text/tab-separated-values"></label></div>
        <div class="mi-paste-panel" hidden><label class="mi-paste-label">含表头的矩阵<textarea class="mi-paste" rows="4" wrap="off" spellcheck="false" placeholder="在此粘贴从 Excel 或文本文件复制的表格"></textarea></label></div>
        <div class="mi-options"><label class="mi-unit-label">矩阵方向<select id="mi-orientation"><option value="auto">自动识别</option><option value="genes">基因在行</option><option value="samples">样本在行</option></select></label>
        <label class="mi-unit-label">表达单位<select class="mi-unit"><option>FPKM</option><option>TPM</option></select></label></div>
        <p id="mi-orientation-hint" class="mi-dim"></p>
        <section id="mi-axis-panel" hidden>${axisMarkup('mi-samples','选择样本',true)}${axisMarkup('mi-genes','选择基因列',false)}</section>
        <div class="mi-status" aria-live="polite"></div>
        <section class="mi-preview" hidden><div class="mi-map-heading"><h3>表达矩阵预览</h3><span id="mi-preview-count"></span></div><div class="mi-table-wrap"><table id="mi-preview-table"><thead></thead><tbody></tbody></table></div></section>
      </div>
      <footer class="mi-actions"><button type="button" class="mi-cancel">取消</button><button type="button" class="mi-apply" disabled>应用矩阵</button></footer>
    `;
    const $ = q => dialog.querySelector(q);
    const state = {mode:'file',file:null,paste:null,seq:0,parsed:null,mapped:null,source:'',
      direction:'genes',samples:null,genes:null};
    let pasteTimer=0;
    const unit=$('.mi-unit'), preview=$('.mi-preview'), status=$('.mi-status'), apply=$('.mi-apply');
    unit.value=initialUnit==='TPM'?'TPM':'FPKM';
    const orientation=$('#mi-orientation'), axisPanel=$('#mi-axis-panel'), sampleBox=$('#mi-samples'), geneBox=$('#mi-genes');
    const examples=$('.mi-examples');
    examples.hidden=!window.EFP_EXAMPLE;
    for (const button of examples.querySelectorAll('button')) button.onclick=()=>saveExample(button.dataset.direction);
    function showStatus(message, error=false) {
      status.textContent=message;
      status.classList.toggle('mi-error',error);
    }
    function clearData(info='') {
      state.parsed=null;state.mapped=null;
      axisPanel.hidden=true; preview.hidden=true; apply.disabled=true;
      $('#mi-orientation-hint').textContent='';
      showStatus(info);
    }
    const pageSize=32;
    // Keep even a transposed whole-transcriptome header cheap to display.
    function renderAxis(box, a, role) {
      const sample=role==='sample';
      const kind=sample?'样本':'基因列';
      const panel=box.querySelector('.mi-axis-content');
      const list=box.querySelector('.mi-axis-list'); list.replaceChildren();
      const search=box.querySelector('.mi-axis-search');
      const redraw=()=>{ renderAxis(box,a,role); renderPreview(); };
      const selected=()=>{ box.querySelector('.mi-selection-count').textContent=a.selected.size+' / '+a.names.length; };
      selected();
      const matching=a.query ? a.order.filter(i=>a.names[i].toLowerCase().includes(a.query.toLowerCase())) : a.order;
      const pages=Math.max(1,Math.ceil(matching.length/pageSize));
      a.page=Math.min(a.page,pages-1);
      panel.querySelector('.mi-prev').disabled=a.page===0;
      panel.querySelector('.mi-next').disabled=a.page>=pages-1;
      panel.querySelector('.mi-page-info').textContent=(a.page+1)+' / '+pages;
      panel.querySelector('.mi-pages').hidden=pages<=1;
      const indices=matching.slice(a.page*pageSize,(a.page+1)*pageSize);
      const pos=sample?new Map(a.order.map((i,n)=>[i,n])):null;
      const frag=document.createDocumentFragment();
      for (const i of indices) {
        const li=node('div','mi-axis-item');
        const label=node('label','mi-axis-label');
        const check=node('input');check.type='checkbox';check.checked=a.selected.has(i);
        check.dataset.index=i;
        check.onchange=()=>{
          if (check.checked) a.selected.add(i);else a.selected.delete(i);
          selected();renderPreview();
        };
        const name=node('span','mi-axis-name',a.names[i]);
        name.title=a.names[i];label.append(check,name);li.append(label);
        if (sample) {
          const position=pos.get(i);
          for (const delta of [-1,1]) {
            const b=node('button','mi-move',delta===-1?'↑':'↓');b.type='button';
            b.dataset.delta=delta;b.dataset.index=i;
            b.setAttribute('aria-label', (delta===-1?'上移 ':'下移 ')+a.names[i]);
            const next=position+delta;
            b.disabled=next<0||next>=a.order.length||Boolean(a.query);
            b.onclick=()=>{
              [a.order[position],a.order[next]]=[a.order[next],a.order[position]];
              a.page=Math.floor(next/pageSize);redraw();
              const button=list.querySelector('[data-delta="'+delta+'"][data-index="'+i+'"]');
              (button?.disabled?list.querySelector('input[data-index="'+i+'"]'):button)?.focus({preventScroll:true});
            };
            li.append(b);
          }
        }
        frag.append(li);
      }
      if (!indices.length)frag.append(node('p','mi-filter-empty','没有匹配的'+kind+'。'));
      list.append(frag);
      search.value=a.query;
      search.oninput=()=>{a.query=search.value.trim();a.page=0;renderAxis(box,a,role);};
      panel.querySelector('.mi-all').onclick=()=>{
        matching.forEach(i=>a.selected.add(i));redraw();
      };
      panel.querySelector('.mi-clear').onclick=()=>{
        matching.forEach(i=>a.selected.delete(i));redraw();
      };
      panel.querySelector('.mi-prev').onclick=()=>{a.page--;renderAxis(box,a,role);};
      panel.querySelector('.mi-next').onclick=()=>{a.page++;renderAxis(box,a,role);};
    }
    function renderPreview() {
      let result;
      state.mapped=null;preview.hidden=true;apply.disabled=true;
      try {result=mappedData(state.parsed,state.direction,state.samples,state.genes);}
      catch(err){showStatus(err.message,true);return;}
      const header=node('tr'); const display=result.samples.slice(0,8);
      for (const name of ['基因',...display]) {
        const th=node('th','',name);th.scope='col';header.append(th);
      }
      $('#mi-preview-table thead').replaceChildren(header);
      const frag=document.createDocumentFragment();
      for (const name of result.geneOrder.slice(0,3)) {
        const tr=node('tr');tr.append(node('th','',name));
        for (const val of result.genes[name].slice(0,display.length))
          tr.append(node('td','',val===null?'NA':String(val)));
        frag.append(tr);
      }
      $('#mi-preview-table tbody').replaceChildren(frag);
      $('#mi-preview-count').textContent='显示前 '+Math.min(3,result.geneOrder.length)+' 个基因、'+display.length+' 个样本';
      showStatus(result.geneOrder.length+' 个基因 · '+result.samples.length+' 个样本 · '+result.missing+' 个缺失值');
      state.mapped=result;preview.hidden=false;apply.disabled=false;
    }
    function orient() {
      if (!state.parsed)return;
      const suggested=detectDirection(state.parsed, Array.isArray(sampleNames)?sampleNames:[],
        Array.isArray(geneNames)&&geneNames.length?geneNames:Object.keys(window.EFP_EXAMPLE?.genes||{}));
      const auto=orientation.value==='auto';
      state.direction=auto?suggested.mode:orientation.value;
      const genesOnRows=state.direction==='genes';
      $('#mi-orientation-hint').textContent=auto ?
        '自动判定：'+(genesOnRows?'基因在行':'样本在行')+'。'+suggested.reason+'。' :
        (genesOnRows?'基因在行，样本在列。':'样本在行，基因在列。');
      state.samples=axis(genesOnRows?state.parsed.columns:state.parsed.rowNames);
      if (!genesOnRows) state.samples.selected=new Set(state.samples.order);
      state.genes=axis(genesOnRows?state.parsed.rowNames:state.parsed.columns);
      if (genesOnRows) state.genes.selected=new Set(state.genes.order);
      sampleBox.open=state.samples.names.length<9;
      geneBox.open=false;geneBox.hidden=genesOnRows;
      renderAxis(sampleBox,state.samples,'sample');
      if(!genesOnRows)renderAxis(geneBox,state.genes,'gene');
      axisPanel.hidden=false;renderPreview();
    }
    orientation.onchange=orient;
    function load(source,text) {
      clearData();
      if (!text.trim()) {if (state.mode==='file')showStatus('所选文件为空。',true);return;}
      try{state.parsed=readMatrix(text);}catch(err){showStatus(err.message,true);return;}
      state.source=source;orient();
    }
    function restore() {
      const saved = state[state.mode];
      if (saved) load(saved.source,saved.text);
      else clearData();
    }
    for (const b of dialog.querySelectorAll('[data-mode]')) b.addEventListener('click',() => {
      const mode = b.dataset.mode;
      if (state.mode === mode) return;
      clearTimeout(pasteTimer);
      if (state.mode === 'paste') state.paste={source:'pasted_matrix.tsv',text:$('.mi-paste').value};
      state.mode = mode;
      for (const m of dialog.querySelectorAll('[data-mode]')) m.setAttribute('aria-pressed',String(m===b));
      $('.mi-file-panel').hidden = mode !== 'file'; $('.mi-paste-panel').hidden = mode !== 'paste';
      restore();
      if (mode === 'paste') $('.mi-paste').focus();
    });
    $('.mi-file').addEventListener('change', async e => {
      const file = e.target.files[0];
      if (!file) return;
      const seq = ++state.seq;
      state.file = null;
      clearData('正在读取文件…');
      try {
        const text = await file.text();
        if (seq !== state.seq || !dialog.isConnected) return;
        state.file = {source:file.name, text};
        if (state.mode === 'file') restore();
      } catch {
        if (seq === state.seq && state.mode === 'file') { clearData(); showStatus('无法读取该文件，请重新选择。',true); }
      }
    });
    $('.mi-paste').addEventListener('input',e => {
      const text = e.target.value;
      state.paste = {source:'pasted_matrix.tsv',text};
      clearData();
      clearTimeout(pasteTimer);
      pasteTimer = setTimeout(() => {
        if (state.mode !== 'paste' || !dialog.isConnected) return;
        load(state.paste.source, state.paste.text);
      },130);
    });
    const close = () => dialog.close();
    $('.mi-close').addEventListener('click',close); $('.mi-cancel').addEventListener('click',close);
    apply.addEventListener('click', async () => {
      if (apply.disabled || !state.mapped) return;
      const {samples, genes, geneOrder} = state.mapped;
      apply.disabled = true;
      try { await onApply({samples,genes,geneOrder,source:state.source,unit:unit.value}); close(); }
      catch { apply.disabled = false; showStatus('应用矩阵失败，请检查样本列并重试。',true); }
    });
    dialog.addEventListener('close',() => {
      clearTimeout(pasteTimer); ++state.seq;
      dialog.remove();
      if (activeDialog === dialog) activeDialog = null;
      if (focusTarget?.isConnected) focusTarget.focus({preventScroll:true});
    },{once:true});
    document.body.append(dialog);
    dialog.showModal();
  };
})();
