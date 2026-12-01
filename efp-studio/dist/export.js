(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const nextFrame = () => new Promise(resolve => setTimeout(resolve, 0));
  const formatNumber = n => n.toLocaleString('zh-CN',{maximumFractionDigits:3});
  const previewRows = 5;
  const previewGeneLimit = 100;
  let view = null;
  let lastFormat = 'svg';
  let lastColumns = 4;
  const canvas = window.EfpCanvas;
  const boards = {single:canvas.automatic(), plate:canvas.automatic()};

  function saveFile(file) {
    const href = URL.createObjectURL(file.blob);
    const link = document.createElement('a');
    link.href = href;
    link.download = file.filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 60000);
  }

  function selectedSVG(session) {
    if (session.single) return session.singleSvg;
    return canvas.fit(session.plate.svg(),session.board);
  }

  function makePages(session) {
    // Typical gene panels fit a single sheet. Tile exceptionally tall figures
    // before reaching the 200-inch compatibility limit of PDF readers.
    const plate = session.plate;
    if (canvas.fixed(session.board) || !plate || plate.heightMM < 4900) return selectedSVG(session);
    const pageRows = Math.max(1, Math.floor(4600 * plate.rows / plate.heightMM));
    const pages = [];
    for (let row = 0; row < plate.rows; row += pageRows) {
      pages.push(plate.svg({startRow:row, rowCount:Math.min(pageRows,plate.rows-row)}));
    }
    return pages;
  }

  function status(message, error = false) {
    el('plate-status').textContent = message;
    el('plate-status').dataset.error = String(error);
  }

  function updateControls() {
    if (!view) return;
    const format = el('output-format').value;
    const zip = format === 'zip';
    const single = view.single;
    const columns = Number(el('plate-columns').value);
    const plate = view.plate;
    const fixed=canvas.fixed(view.board);
    const separate=single||zip;
    const mmWidth = fixed ? view.board.width : separate ? parseFloat(view.singleSvg.getAttribute('width')) : plate.widthMM;
    const mmHeight = fixed ? view.board.height : separate ? parseFloat(view.singleSvg.getAttribute('height')) : plate.heightMM;
    el('columns-field').hidden = single;
    el('plate-columns').disabled = zip || !!view.controller;
    el('output-format').disabled = !!view.controller;
    sizeControl.disable(!!view.controller);
    paperControl.disable(!!view.controller);
    el('plate-layout-label').textContent = single ? '当前基因 · '+view.sampleCount+' 个样本' : zip ?
      view.names.length.toLocaleString() + ' 张独立 SVG' : plate.rows.toLocaleString() + ' 行 × ' + Math.min(plate.columns,view.names.length) + ' 列';
    const mm = [mmWidth,mmHeight].map(formatNumber).join(' × ')+' mm';
    const px = [mmWidth,mmHeight].map(v=>Math.round(v*300/25.4).toLocaleString('zh-CN')).join(' × ')+' px';
    el('plate-size-label').textContent = !view.paperValid ? '请填写有效尺寸' : (zip ? '每张 '+mm : format==='tif' ? mm+' · '+px : mm);
    const note = el('preview-note');
    let message = '';
    if (zip) message = '预览首个基因。ZIP 中每个基因各占一张画布。';
    else if (!single && plate.geneCount>previewGeneLimit && plate.rows>previewRows) message = '预览前 '+previewRows+' 行，下载包含全部 '+plate.rows.toLocaleString()+' 行。';
    if (!fixed && !single && format==='pdf' && plate.heightMM>=4900) message += ' 超长 PDF 会按完整行分页。';
    if (fixed) message += ' 图形居中排列，超过画布边界时等比缩小。';
    note.textContent = message.trim();
    note.hidden = !message;
    el('plate-save').disabled = !!view.controller || !view.paperValid;
    el('plate-save').querySelector('span').textContent = view.controller ? '正在生成…' :
      (zip ? '下载 ZIP' : single ? '下载单图' : '下载组图');
    lastColumns = columns;
  }

  function updatePreview() {
    if (!view) return;
    const preview = el('plate-preview');
    const zip=el('output-format').value==='zip';
    const fixed=canvas.fixed(view.board);
    preview.classList.toggle('paper-proof', fixed);
    if (fixed) preview.style.setProperty('--paper-aspect',view.board.width/view.board.height);
    if (view.single || zip) {
      const api=window.PistilExport;
      const gene=view.single ? view.current : view.names[0];
      const snap=api.snapshot({...view.configForGene(gene),sizePercent:view.percent,artboard:view.board});
      view.singleFilename=api.filename(snap);
      view.singleSvg=new DOMParser().parseFromString(api.serialize(snap),'image/svg+xml').documentElement;
      preview.classList.remove('long-proof');
      preview.replaceChildren(view.singleSvg.cloneNode(true));
    } else {
      const columns=Number(el('plate-columns').value);
      if (!view.plate || view.plate.columns!==columns || view.platePercent!==view.percent) {
        view.plate=window.PistilPlate.create({names:view.names,configForGene:view.configForGene,percent:view.percent,columns});
        view.platePercent=view.percent;
      }
      const rows = view.plate.geneCount<=previewGeneLimit ? view.plate.rows : Math.min(previewRows,view.plate.rows);
      preview.classList.toggle('long-proof',!fixed && rows>previewRows);
      const proof=view.plate.svg(fixed ? {previewRows:rows} : {rowCount:rows});
      preview.replaceChildren(canvas.fit(proof,view.board));
    }
    preview.style.setProperty('--proof-width',fixed ? '100%' : view.percent+'%');
    status('');
    updateControls();
  }

  async function exportPicture() {
    const session = view;
    if (!session || session.controller || !session.paperValid) return;
    const ctrl = new AbortController();
    session.controller = ctrl;
    const format = el('output-format').value;
    const single = session.single;
    updateControls();
    status('正在生成文件…');
    try {
      await nextFrame();
      if (ctrl.signal.aborted) return;
      let file;
      if (format==='zip') {
        file = await window.exportAllGenes({
          names:session.names,configForGene:name=>({...session.configForGene(name),sizePercent:session.percent,artboard:session.board}),signal:ctrl.signal,
          onProgress:(count,total)=>{if (!ctrl.signal.aborted) status('正在打包 '+count+' / '+total+' 张 SVG');}
        });
      } else {
        const stem = single ? session.singleFilename.replace(/\.svg$/i,'') : session.plate.filenameStem;
        let blob;
        if (format==='pdf') {
          const pages = makePages(session);
          if (window.EfpPDF.needsPrint?.(pages)) {
            await window.EfpPDF.print(pages);
            if (!ctrl.signal.aborted) status('在打印窗口选择“另存为 PDF”即可保存。');
            return;
          }
          blob = await window.EfpPDF.encode(pages);
        } else if (format==='tif') {
          blob = await window.EfpTIFF.encode(selectedSVG(session), {
            signal:ctrl.signal,
            onProgress:fraction=>{if (!ctrl.signal.aborted) status('正在生成 TIFF · '+Math.round(fraction*100)+'%');}
          });
        } else {
          const svg = selectedSVG(session);
          const xml = '<?xml version="1.0" encoding="UTF-8"?>\n'+new XMLSerializer().serializeToString(svg);
          blob = new Blob([xml], {type:'image/svg+xml;charset=utf-8'});
        }
        file = {blob,filename:stem+(format==='tif'?'_300dpi':'')+'.'+format};
      }
      if (ctrl.signal.aborted || session!==view) return;
      saveFile(file);
      status('已开始下载 '+file.filename);
    } catch (error) {
      if (!ctrl.signal.aborted && session===view) status('生成失败：'+error.message,true);
    } finally {
      if (session===view) {session.controller=null;updateControls();}
    }
  }

  function open(options) {
    const session = Object.assign({},options,{controller:null});
    const dialog = el('plate-dialog');
    if (dialog.open) return;
    view=session;
    session.board={...boards[session.single?'single':'plate']};
    session.paperValid=true;
    paperControl.show(session.board);
    session.percent=window.EfpSize.validate(session.percent);
    sizeControl.set(session.percent);
    el('export-size-label').textContent=session.single?'单图大小':'每张子图大小';
    const format=el('output-format');
    const zipOption=format.querySelector('[value="zip"]');
    zipOption.disabled=session.single;
    zipOption.hidden=session.single;
    format.value=session.single && lastFormat==='zip' ? 'svg' : lastFormat;
    el('plate-columns').value=String(lastColumns);
    el('plate-title').textContent=session.single ? '导出当前基因' : '全部基因组图';
    el('plate-description').textContent=session.single ? session.current+' · '+session.source :
      session.names.length.toLocaleString()+' 个基因 · 按矩阵行序从左到右排列';
    updatePreview();
    dialog.showModal();
  }

  const paperControl=canvas.controls(el('artboard-settings'),(board,valid)=>{
    if (!view) return;
    view.paperValid=valid;
    if (!valid) {updateControls();return;}
    view.board=board;boards[view.single?'single':'plate']={...board};
    updatePreview();
  });
  const sizeControl=window.EfpSize.control(el('plate-size'),'导出单张图大小',percent=>{
    if(!view)return;
    view.percent=percent;view.onSize(percent);updatePreview();
  });
  const dialog=el('plate-dialog');
  el('plate-columns').addEventListener('change',updatePreview);
  el('output-format').addEventListener('change',()=>{
    lastFormat=el('output-format').value;
    updatePreview();
  });
  el('plate-save').addEventListener('click',exportPicture);
  el('plate-close').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>{
    if (view?.controller) view.controller.abort();
    view=null;
    el('plate-preview').replaceChildren();
  });
  window.openExpressionExport=open;
})();
