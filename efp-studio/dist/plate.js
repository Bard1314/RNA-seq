(() => {
  'use strict';

  const ns = 'http://www.w3.org/2000/svg';
  const font = 'Arial, Noto Sans CJK SC, Microsoft YaHei, sans-serif';
  const black = '#25312c';
  const secondary = '#46564d';
  const margin = 16;
  const baseCellWidth = 200;
  const columnGap = 16;
  const rowGap = 17;
  const drawingScale = 0.71;
  const unitsPerMM = 4;
  const geneFontSize = 12;
  const geneLeading = 14;
  const sampleFontSize = 9;
  const measureContext = document.createElement('canvas').getContext('2d');

  function element(parent, tag, attrs, content) {
    const node = document.createElementNS(ns, tag);
    for (const [key,value] of Object.entries(attrs || {})) node.setAttribute(key,String(value));
    if (content !== undefined) node.textContent = String(content);
    if (parent) parent.append(node);
    return node;
  }

  function label(parent, x, y, value, size, style) {
    const text = element(parent,'text',{x,y,'font-size':size,fill:black,...style},value);
    return text;
  }

  function textWidth(value, size, bold) {
    measureContext.font = (bold ? '600 ' : '') + size + 'px ' + font;
    return measureContext.measureText(value).width;
  }

  function linesFor(name, size, limit, bold=false) {
    if (textWidth(name,size,bold) <= limit) return [name];
    const lines = [];
    let line = '';
    // Break long identifiers at a Unicode character boundary, without dropping characters.
    for (const ch of name) {
      const extended = line + ch;
      if (line && textWidth(extended,size,bold) > limit) {
        lines.push(line);
        line = ch;
      } else line = extended;
    }
    if (line) lines.push(line);
    return lines;
  }

  function tick(value) {
    return value === 0 ? '0' : String(Number(value.toPrecision(3)));
  }

  function gradient(defs, id, palette) {
    const grad = element(defs, 'linearGradient', {id, x1:'0%', y1:'0%', x2:'100%', y2:'0%'});
    palette.forEach((c,i) => element(grad,'stop',{offset:i/(palette.length-1),'stop-color':c}));
  }

  function drawRamp(parent, x, y, length, domain, palette, gradientID, compact) {
    const height = compact ? 4 : 6;
    const [minimum,maximum]=domain;
    const color = maximum > minimum ? 'url(#' + gradientID + ')' : palette[0];
    element(parent,'rect',{x,y,width:length,height,fill:color,stroke:'#78867e','stroke-width':0.35});
    const fractions = maximum <= minimum ? [0] : (compact || length < 140 ? [0,0.5,1] : [0,0.25,0.5,0.75,1]);
    fractions.forEach(f => {
      const point = x + length*f;
      element(parent,'line',{x1:point,x2:point,y1:y+height,y2:y+height+2,stroke:secondary,'stroke-width':0.50});
      const anchor = f === 0 ? 'start' : f === 1 ? 'end' : 'middle';
      label(parent,point,y+height+(compact ? 9.5 : 12),tick(minimum*(1-f)+maximum*f),compact ? 8.6 : 10,
        {'text-anchor':anchor,fill:secondary});
    });
  }

  function drawMissing(parent,x,y,color,size=9.5) {
    element(parent,'rect',{x,y:y-7.5,width:8,height:8,fill:color,stroke:'#78867e','stroke-width':0.4});
    label(parent,x+12,y,'NA',size,{fill:secondary});
  }

  function specimenX(shape, shapes, cellWidth) {
    const span = shapes[shapes.length-1].center - shapes[0].center;
    return span > 0 ? 11 + (shape.center - shapes[0].center)/span * (cellWidth - 25) : cellWidth/2;
  }

  function drawGene(parent, entry, layout, base, displaySamples, perGene, gradientID, insetH, cellWidth) {
    const {snap, geneLines, index} = entry;
    const g = element(parent,'g',{'data-gene':snap.gene,'data-gene-index':index,
      transform:'translate(' + (margin+layout*(cellWidth+columnGap)) + ' 0)'});
    element(g,'title',{},snap.gene);
    geneLines.forEach((line,i) => label(g,0,11.6 + geneLeading*i,line,geneFontSize,{'font-weight':600}));
    if (snap.template) {
      g.append(window.PistilExport.templatePanel(snap,0,base-insetH,cellWidth-3,insetH,'gene-'+index));
    } else snap.shapes.forEach((shape,i) => {
      const x = specimenX(shape,snap.shapes,cellWidth);
      const value = snap.values[i];
      const sample = element(g,'g',{'data-sample':snap.sampleNames[i], 'data-raw':value ?? 'NA',
        'data-mapped':snap.transformed[i] ?? 'NA'});
      element(sample,'title',{},snap.sampleNames[i] + ' · ' + (value ?? 'NA') + ' ' + snap.unit);
      element(sample,shape.tag,{
        [shape.tag === 'path' ? 'd' : 'points']:shape.geom,
        transform:'translate(' + (x-shape.center*drawingScale) + ' ' + (base-149*drawingScale) + ') scale(' + drawingScale + ')',
        fill:snap.colors[i],stroke:black,'stroke-width':0.80,'stroke-linejoin':'round','stroke-linecap':'round'
      });
      label(sample,x,base+13.2,displaySamples[i],sampleFontSize,{'text-anchor':'middle',fill:secondary});
    });
    if (perGene) {
      drawRamp(g,0,base+20,cellWidth-5,snap.domain,snap.palette,gradientID,true);
    }
  }

  function create({names,configForGene,columns=4,percent=100}) {
    const ratio=window.EfpSize.validate(percent)/100;
    const cellWidth=baseCellWidth*ratio;
    const ordered = Array.from(names);
    if (!ordered.length) throw new Error('没有可排版的基因。');
    if (!Number.isInteger(columns) || columns<1 || columns>6) throw new Error('组合图列数应为 1 到 6。');
    const refs = new Map();
    const rows = [];
    const entries = ordered.map((name,index) => {
      const snap = window.PistilExport.snapshot(configForGene(name));
      if (!refs.has(snap.shapes)) refs.set(snap.shapes, snap.shapes.map(shape => ({...shape})));
      snap.shapes = refs.get(snap.shapes);
      const geneLines = linesFor(snap.gene,geneFontSize,cellWidth-2,true);
      const row = Math.floor(index/columns);
      if (!rows[row]) rows[row] = {first:index, headingLines:0};
      rows[row].headingLines = Math.max(rows[row].headingLines,geneLines.length);
      return {snap,index,geneLines};
    });
    const first = entries[0].snap;
    const perGene = !first.sharedScale;
    const hasMissing = entries.some(e => e.snap.values.some(v => v === null));
    const plottedColumns = Math.min(columns,entries.length);
    const width = 2*margin + plottedColumns*cellWidth + (plottedColumns-1)*columnGap;
    const innerWidth = width-2*margin;
    const longSamples = !first.template && first.sampleNames.some(name => textWidth(name,sampleFontSize) > 27);
    const displaySamples = longSamples ? first.sampleNames.map((_,i) => String(i+1)) : first.sampleNames;
    const keyCols = Math.min(3,plottedColumns);
    const keyWidth = (innerWidth-(keyCols-1)*columnGap)/keyCols;
    const sampleKey = longSamples ? first.sampleNames.map((name,i) =>
      linesFor((i+1)+'  '+name,9.5,keyWidth-3)) : [];
    const unit = first.scaleLabel;
    const insetH = first.template ? Math.max(50*ratio,Math.min(325*ratio,(cellWidth-3)*first.template.viewBox[3]/first.template.viewBox[2])) : 0;
    const rowOffsets = [0];
    rows.forEach(row => {
      row.base = (row.headingLines-1)*geneLeading + (first.template ? 19+insetH : 91);
      row.height = row.base + (perGene ? 36 : 15);
      rowOffsets.push(rowOffsets[rowOffsets.length-1]+row.height+rowGap);
    });

    const keyRowHeights = [];
    sampleKey.forEach((lines,i) => {
      const r = Math.floor(i/keyCols);
      keyRowHeights[r] = Math.max(keyRowHeights[r] || 0,lines.length*12.2);
    });
    const keyHeight = sampleKey.length ? 12 + keyRowHeights.reduce((a,b) => a+b+3,0) : 0;
    const legendTitle = (first.method!=='none' ? first.scopeLabel+' · '+first.inputLabel : unit) + (perGene ? '  ·  Scale per gene' : '  ·  Shared scale');
    const titleLines=linesFor(legendTitle,10.6,innerWidth-32);
    const longLegend = titleLines.length>1 || (textWidth(legendTitle,10.6)+170>innerWidth);
    const footerHeight = (perGene ? 23 : (plottedColumns===1 || longLegend ? 53 : 41)) + (titleLines.length-1)*13 + keyHeight;
    const shortHeader = 2;
    const continuationHeader = 16;
    const figureHeight = (from,to) => {
      const head = from===0 && to===rows.length ? shortHeader : continuationHeader;
      return margin + head + rowOffsets[to]-rowOffsets[from]-rowGap + 15 + footerHeight + 8;
    };

    function drawFooter(svg, top, gradientID) {
      const g = element(svg,'g',{id:'plate-legend',transform:'translate('+margin+' '+top+')'});
      element(g,'line',{x1:0,x2:innerWidth,y1:0,y2:0,stroke:'#c7cec9','stroke-width':0.55});
      titleLines.forEach((line,i)=>label(g,0,17+13*i,line,10.6,{fill:black}));
      const headEnd=17+13*(titleLines.length-1);
      if (perGene) {
        if (hasMissing) drawMissing(g,innerWidth-22,17,first.missing);
      } else if (plottedColumns===1 || longLegend) {
        drawRamp(g,0,headEnd+9,innerWidth-(hasMissing ? 35 : 0),first.domain,first.palette,gradientID,false);
        if (hasMissing) drawMissing(g,innerWidth-24,headEnd+14,first.missing);
      } else {
        const rampX = Math.max(148,Math.ceil(textWidth(legendTitle,10.6))+18);
        const rampLength = Math.min(254,innerWidth-rampX-(hasMissing ? 39 : 0));
        drawRamp(g,rampX,10.5,rampLength,first.domain,first.palette,gradientID,false);
        if (hasMissing) drawMissing(g,rampX+rampLength+14,17,first.missing);
      }
      if (sampleKey.length) {
        let y = footerHeight-keyHeight+4;
        const keys = element(g,'g',{'data-sample-key':'true'});
        label(keys,0,y,'Samples',9.5,{'font-weight':600});
        y += 13;
        for (let r=0;r<keyRowHeights.length;r++) {
          for (let c=0;c<keyCols;c++) {
            const lines = sampleKey[r*keyCols+c];
            if (lines) lines.forEach((v,i) => label(keys,c*(keyWidth+columnGap),y+i*12.2,v,9.5,{fill:secondary}));
          }
          y += keyRowHeights[r]+3;
        }
      }
    }

    function svg({startRow=0,rowCount=rows.length, previewRows=rowCount}={}) {
      if (!Number.isInteger(startRow) || startRow<0 || startRow>=rows.length ||
          !Number.isInteger(rowCount) || rowCount<1) throw new Error('组合图行范围无效。');
      const end = Math.min(rows.length,startRow+rowCount);
      const renderEnd = Math.min(end,startRow+previewRows);
      const partial = startRow!==0 || end!==rows.length;
      const firstIndex = startRow*columns;
      const lastIndex = Math.min(ordered.length,renderEnd*columns);
      const height = figureHeight(startRow,end);
      const subject=first.template ? first.templateName : 'Expression';
      const root = element(null,'svg',{version:'1.1',width:(width/unitsPerMM)+'mm',height:(height/unitsPerMM)+'mm',
        viewBox:'0 0 '+width+' '+height,'font-family':font,role:'img','aria-label':subject+' gene expression',
        'data-plate-rows':end-startRow,'data-start-row':startRow,'data-gene-count':lastIndex-firstIndex});
      element(root,'title',{},subject+' expression · '+first.matrixName);
      element(root,'desc',{},'Genes follow matrix row order. Read the panels from left to right, then top to bottom. '+
        (perGene ? 'Each panel has a separate scale.' : 'All panels share one scale.')+
        ' Raw units: '+first.unit+'. Colour mapping: '+unit+'.');
      const members=entries.slice(firstIndex,lastIndex);
      element(root,'metadata',{},JSON.stringify({
        matrix:first.matrixName,template:first.templateName,unit:first.unit,transform:unit,
        geneCount:ordered.length,columns,firstRow:startRow+1,lastRow:end,
        samples:first.sampleNames,scope:first.scope,normalization:first.mode,method:first.method,inputTransform:first.transform,regions:first.template?.mapping,sourceColorKey:window.PistilExport.sourceColorKey(first.template),colors:first.palette,missingColor:first.missing,
        genes:members.map(({snap,index})=>({rowInMatrix:index+1,name:snap.gene,raw:snap.values,
          input:snap.inputValues,transformed:snap.transformed,colorDomain:snap.domain}))
      }));
      element(root,'rect',{width,height,fill:'#ffffff'});
      const gradientID='plate-ramp';
      gradient(element(root,'defs',{}),gradientID,first.palette);
      if (partial) {
        label(root,margin,margin+5,'Genes '+(firstIndex+1)+'–'+lastIndex+' / '+ordered.length,10,{fill:secondary});
      }
      let top = margin + (partial ? continuationHeader : shortHeader);
      for (let r=startRow;r<renderEnd;r++) {
        const row=rows[r];
        const rowGroup=element(root,'g',{'data-plate-row':r,'data-y':top,'data-height':row.height,
          transform:'translate(0 '+top+')'});
        for (let c=0;c<columns && row.first+c<entries.length;c++) {
          drawGene(rowGroup,entries[row.first+c],c,row.base,displaySamples,perGene,gradientID,insetH,cellWidth);
        }
        top += row.height+rowGap;
      }
      top += rowOffsets[end]-rowOffsets[renderEnd];
      drawFooter(root,top-rowGap+15,gradientID);
      return root;
    }

    const source = first.matrixName.replace(/\.[a-z0-9]{1,8}$/i,'');
    const filenameStem = window.PistilExport.portableStem(source || 'rice_pistil')+'_plate_'+
      (first.log ? 'log2' : '')+first.unit+'_'+(first.mode === 'all' ? 'global' : first.mode);
    return Object.freeze({svg,rows:rows.length,columns,geneCount:ordered.length,filenameStem,
      widthMM:width/unitsPerMM,heightMM:figureHeight(0,rows.length)/unitsPerMM});
  }

  window.PistilPlate=Object.freeze({create});
})();
