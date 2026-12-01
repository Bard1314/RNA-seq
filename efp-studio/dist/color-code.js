(() => {
  'use strict';
  const headerKey = value => value.toLowerCase().replace(/[\s_-]/g, '');
  const columnKinds = new Map(Object.entries({
    sample:'sample', samples:'sample', samplename:'sample', sampleid:'sample', tissue:'sample', stage:'sample',
    region:'sample', name:'sample', id:'sample', 样本:'sample', 样本名:'sample', 样本名称:'sample', 样本编号:'sample',
    部位:'sample', 组织:'sample', 时期:'sample', 区域:'sample',
    rgb:'rgb', rgb值:'rgb', rgbcolor:'rgb', rgbcolour:'rgb', rgb颜色:'rgb', rgb颜色值:'rgb',
    hex:'hex', hexcolor:'hex', hexcolour:'hex', hex值:'hex', 十六进制:'hex', 十六进制颜色:'hex', 十六进制色值:'hex',
    color:'color', colour:'color', colorcode:'color', colourcode:'color', colorvalue:'color',
    sourcecolor:'color', sourcecolour:'color', 颜色:'color', 颜色代码:'color', 颜色编码:'color', 原色:'color', 色值:'color'
  }));

  // Only opaque source colours identify a region. A gradient or "none" is not a colour code.
  function normalize(input) {
    const value = String(input ?? '').trim();
    const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(value);
    if (hex) {
      const digits = hex[1].length === 3 ? Array.from(hex[1], ch => ch + ch).join('') : hex[1];
      return '#' + digits.toUpperCase();
    }
    const css = /^rgb\(\s*([^()]+)\s*\)$/i.exec(value);
    const channels = (css ? css[1] : value).trim().replace(/，/g, ',');
    const parts = channels.includes(',') ? channels.split(/\s*,\s*/) : css ? channels.split(/\s+/) : [];
    if (parts.length !== 3) return null;
    const bytes = [];
    for (const part of parts) {
      if (/^\d{1,3}$/.test(part) && Number(part) <= 255) {
        bytes.push(Number(part));
      } else if (css && /^(?:\d+(?:\.\d+)?|\.\d+)%$/.test(part) && parseFloat(part) <= 100) {
        bytes.push(Math.round(255 * parseFloat(part) / 100));
      } else if (css && /^(?:\d+\.\d+|\.\d+)$/.test(part) && Number(part) <= 255) {
        bytes.push(Math.round(Number(part)));
      } else return null;
    }
    return '#' + bytes.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  // Respect quoted fields and rgb(...) when CSV uses commas inside a colour value.
  function readRecords(input) {
    const text = String(input ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const firstLine = text.split('\n').find(line => line.trim());
    if (!firstLine) throw Error('颜色编码表为空。');
    const sep = firstLine.includes('\t') ? '\t' : ',';
    const rows = [];
    let row = [], field = '', quoted = false, closed = false, rgbGroup = false, line = 1, start = 1;
    const fail = message => { throw Error('颜色编码表第 ' + line + ' 行' + message); };
    for (let i = 0; i <= text.length; i++) {
      const end = i === text.length, ch = text[i];
      if (quoted) {
        if (end) fail('的引号未闭合。');
        if (ch === '"') {
          if (text[i + 1] === '"') {field += '"';i++;}
          else {quoted = false;closed = true;}
        } else {
          field += ch;
          if (ch === '\n') line++;
        }
      } else if (end || ch === '\n') {
        if (row.length || field.trim() || closed) rows.push({line:start, fields:[...row, field.trim()]});
        row=[];field='';closed=false;rgbGroup=false;start=++line;
      } else if (ch === sep && !rgbGroup) {
        row.push(field.trim());field='';closed=false;
      } else if (closed) {
        if (ch !== ' ' && ch !== '\t') fail('的引号后有多余字符。');
      } else if (ch === '"') {
        if (field.trim()) fail('的引号位置有误。');
        quoted = true;field = '';
      } else {
        if (sep === ',' && ch === '(' && /^rgb$/i.test(field.trim())) rgbGroup=true;
        if (ch === ')') rgbGroup=false;
        field += ch;
      }
    }
    return {rows, sep};
  }

  function parse(text, name='colorcode.txt') {
    const {rows, sep} = readRecords(text);
    const kinds = rows[0].fields.map(v => columnKinds.get(headerKey(v)));
    const colorCols = kinds.map((kind,i) => kind && kind !== 'sample' ? i : -1).filter(i => i >= 0);
    const named = kinds.includes('sample') && colorCols.length > 0;
    if (named && kinds.filter(k => k === 'sample').length !== 1) throw Error('颜色编码表需要唯一的样本名称列。');
    const header = named ? rows.shift().fields : null;
    if (!rows.length) throw Error('颜色编码表只有表头，请提供至少一条样本记录。');
    const samplesByColor = new Map(), entries = [];
    for (const {line, fields} of rows) {
      const fail = msg => {throw Error('颜色编码表第 ' + line + ' 行：' + msg);};
      let cells = fields;
      // Also accept the common export "sample,252,6,6,#FC0606" with an unquoted triplet.
      if (sep === ',' && cells.length >= 4 && (header ? cells.length === header.length+2 : cells.length <= 5)) {
        const count = cells.length;
        const possible = [1,0,2].filter(i => i+2 < count &&
          cells.slice(i,i+3).every(c => /^\d{1,3}$/.test(c) && Number(c) <= 255));
        const explicitHex = cells.find(v => /^#/.test(v));
        const consistent = possible.find(i => explicitHex && normalize(cells.slice(i,i+3).join(',')) === normalize(explicitHex));
        const rgbIdx = header ? kinds.indexOf('rgb') : (consistent ?? possible[0] ?? -1);
        if (rgbIdx >= 0 && cells.slice(rgbIdx,rgbIdx+3).length===3)
          cells = [...cells.slice(0,rgbIdx),cells.slice(rgbIdx,rgbIdx+3).join(','),...cells.slice(rgbIdx+3)];
      }
      if (header && cells.length !== header.length) fail('列数与表头不一致。');
      if (!header && (cells.length < 2 || cells.length > 3)) fail('请用制表符分隔样本名和 RGB 或 HEX 色值。');
      let sampleIndex = named ? kinds.indexOf('sample') : 0;
      if (!named && normalize(cells[0])) {
        const other = cells.map((c,i) => c && !normalize(c) ? i : -1).filter(i => i >= 0);
        if (other.length === 1) sampleIndex = other[0];
      }
      const sample = cells[sampleIndex];
      if (!sample) fail('样本名为空。');
      const colorFields = (named ? colorCols.map(i => cells[i]) : cells.filter((_,i) => i !== sampleIndex)).filter(Boolean);
      if (!colorFields.length) fail('样本「' + sample + '」缺少色值。');
      const colors = colorFields.map(v => {
        const color = normalize(v);
        if (!color) fail('无效的色值「' + v + '」。请输入 #RGB、#RRGGBB 或 0–255 的 RGB 三元组。');
        return color;
      });
      const color = colors[0];
      if (colors.some(c => c !== color)) fail('样本「' + sample + '」的 RGB 与 HEX 色值不一致。');
      const existing = samplesByColor.get(color);
      if (existing && existing.sample !== sample)
        fail(color + ' 已在第 ' + existing.line + ' 行分配给「' + existing.sample + '」，不能同时分配给「' + sample + '」。');
      if (!existing) samplesByColor.set(color, {sample,line});
      entries.push({sample,color,line});
    }
    return {name:String(name || 'colorcode.txt'),entries};
  }

  function resolve(code, regions, sampleNames) {
    const names=Array.from(sampleNames);
    const exact=new Set(names), folded=new Map();
    for (const name of exact) {
      const key=name.toLowerCase();
      if (!folded.has(key)) folded.set(key,[]);
      folded.get(key).push(name);
    }
    function match(sample) {
      if (exact.has(sample)) return {sampleName:sample,status:'matched'};
      const options=folded.get(sample.toLowerCase()) || [];
      if (options.length===1) return {sampleName:options[0],status:'matched'};
      return {sampleName:null,status:options.length?'ambiguous-sample':'unknown-sample'};
    }
    const sources=Array.from(regions,r=>({id:r.id,color:normalize(r.sourceColor)}));
    const regionIdsByColor=new Map();
    for (const {id,color} of sources) {
      if (!color) continue;
      if (!regionIdsByColor.has(color)) regionIdsByColor.set(color,[]);
      regionIdsByColor.get(color).push(id);
    }
    const mapping=Object.create(null), resolvedByColor=new Map();
    const unused=new Set(), usedNames=new Set();
    const rows=code.entries.map(entry=>{
      const result=match(entry.sample);
      const regionIds=regionIdsByColor.get(entry.color) || [];
      if (!regionIds.length) unused.add(entry.color);
      resolvedByColor.set(entry.color,result);
      return {...entry,sampleName:result.sampleName,
        status:result.status==='matched' && !regionIds.length?'no-region':result.status,regionIds};
    });
    const details=sources.map(({id,color})=>{
      const result=resolvedByColor.get(color);
      if (result?.sampleName!=null) {
        mapping[id]=result.sampleName;
        usedNames.add(result.sampleName);
      }
      return {id,color,sampleName:result?.sampleName??null,status:result?.status||(color?'no-code':'no-color')};
    });
    const unmatchedRegions=details.filter(r=>r.status!=='matched').map(r=>r.id);
    return {mapping,rows,regions:details,missingSamples:names.filter(name=>!usedNames.has(name)),unusedColors:[...unused],
      unmatchedRegions,matchedRegions:details.length-unmatchedRegions.length,
      matchedSamples:names.filter(name=>usedNames.has(name)),totalRegions:details.length};
  }
  window.EfpColorCode=Object.freeze({normalize,parse,resolve});
})();
