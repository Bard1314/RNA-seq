(() => {
  'use strict';
  const namespace = 'http://www.w3.org/2000/svg';
  const width = 880;
  const height = 232;
  const scale = 1.72;
  const sampleBaseline = 182;
  const textFont = 'Arial, Noto Sans CJK SC, Microsoft YaHei, sans-serif';
  const ink = '#293831';
  let current = null;
  let interactiveGroups = [];
  let idCounter = 0;

  function svgNode(tag, attributes = {}, label) {
    const n = document.createElementNS(namespace, tag);
    Object.entries(attributes).forEach(([key, value]) => n.setAttribute(key, String(value)));
    if (label !== undefined) n.textContent = xmlText(label);
    return n;
  }

  function specimenPosition(shape, shapes) {
    // Preserve the original horizontal order/relative gaps while allowing room for sample labels.
    const start = shapes[0].center;
    const end = shapes[shapes.length - 1].center;
    return end === start ? width / 2 : 66 + (shape.center - start) * (width - 132) / (end - start);
  }

  function transformedLabel(value) {
    if (!Number.isFinite(value)) return 'NA';
    if (value === 0) return '0';
    return Number(value.toPrecision(5)).toString();
  }

  function legendTick(value) {
    if (value === 0) return '0';
    return Number(value.toPrecision(4)).toString();
  }

  function unit(config) {
    return config.scaleLabel || (config.log ? `log₂(${config.unit} + 1)` : config.unit);
  }

  function xmlText(value) {
    // XML 1.0 excludes control characters and unpaired UTF-16 surrogates.
    return String(value).replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '\uFFFD');
  }

  function exportSnapshot(config) {
    const raw = Array.from(config.values, v => Number.isFinite(v) ? v : null);
    const values = Array.from(config.transformed, v => Number.isFinite(v) ? v : null);
    const max = Number.isFinite(config.max) ? config.max : 0;
    const min = Number.isFinite(config.min) ? config.min : 0;
    const mode = config.mode || (config.scope === 'gene' ? 'gene' : 'all');
    const inputs = Array.from(config.inputValues || (config.log ? raw.map(v => v === null ? null : Math.log1p(v)/Math.LN2) : raw),v=>Number.isFinite(v) ? v : null);
    const missing = config.color(null, max);
    const palette = Array.from(config.palette);
    return {
      artboard:config.artboard ? {...config.artboard} : null,
      sizePercent:window.EfpSize.validate(config.sizePercent), gene: xmlText(config.gene), matrixName: xmlText(config.matrixName || ''), 
      template:config.template || null, templateName: xmlText(config.template?.name || config.templateName || 'template.svg'), unit: config.unit || 'FPKM',
      log: Boolean(config.log), scope: config.scope, sampleNames: Array.from(config.sampleNames, n => xmlText(n)),
      shapes: config.shapes || [], max, min, domain:[min,max], palette, missing, values: raw, transformed: values, inputValues:inputs,
      transform:config.transform || (config.log?'log':'raw'), mode, method:config.method || 'none',
      inputLabel:config.inputLabel || (config.log?'log₂('+config.unit+' + 1)':config.unit), scaleLabel:unit(config), scopeLabel:config.scopeLabel || (mode==='gene'?'当前基因色标':'全矩阵共用色标'),
      sharedScale:config.sharedScale ?? mode!=='gene',
      colors: values.map(v => config.color(v, max))
    };
  }

  function sourceColorKey(template) {
    const key = template?.colorCode;
    if (!key || !Array.isArray(key.entries)) return undefined;
    return {
      filename:key.name,
      samplesBySourceColor:Object.fromEntries(key.entries.map(({color,sample}) => [color,sample]))
    };
  }

  function utf8Length(char) {
    const code = char.codePointAt(0);
    if (code <= 0x7f) return 1;
    if (code <= 0x7ff) return 2;
    return code <= 0xffff ? 3 : 4;
  }

  function portableStem(value, maxBytes = 140) {
    const cleaned = xmlText(value).normalize('NFC')
      .replace(/[<>:"/\\|?*\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, '_')
      .trim().replace(/^[. ]+|[. ]+$/g, '');
    let out = '';
    let bytes = 0;
    for (const char of cleaned) {
      bytes += utf8Length(char);
      if (bytes > maxBytes) break;
      out += char;
    }
    out = out.replace(/[. ]+$/g, '');
    if (!out) return 'gene';
    if (/^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³]|CONIN\$|CONOUT\$)(?:[. ]|$)/i.test(out)) return '_' + out;
    return out;
  }

  function filename(config) {
    const scaleName = config.mode === 'all' || !config.mode ? (config.scope === 'gene' ? 'gene' : 'global') : config.mode;
    return `${portableStem(config.gene)}_${config.log ? 'log2' : ''}${config.unit}_${scaleName}.svg`;
  }

  function installStyle() {
    if (document.getElementById('pistil-plot-style')) return;
    const style = document.createElement('style');
    style.id = 'pistil-plot-style';
    style.textContent = `
      .pistil-plate-svg { display:block; width:100%; height:auto; overflow:visible; }
      .pistil-interactive { cursor:pointer; outline:none; -webkit-tap-highlight-color:transparent; }
      .pistil-label-field, .pistil-key-focus { opacity:0; }
      .pistil-interactive:is(:hover,:focus-visible,[data-selected="true"]) .pistil-label-field { opacity:1; }
      .pistil-interactive:is(:hover,:focus-visible,[data-selected="true"]) .pistil-sample-label { fill:#245641; font-weight:700; }
      .template-region:focus-visible,.template-region[data-selected="true"] { outline:2px solid #267753; outline-offset:2px; }
      .template-scene { display:block; width:100%; height:auto; max-height:65vh; }
      .pistil-interactive:focus-visible .pistil-key-focus { opacity:1; }
      .pistil-tooltip { box-sizing:border-box; position:absolute; z-index:4; pointer-events:none;
        width:max-content; max-width:min(230px, 95%); padding:10px 13px 11px; text-align:left;
        font:12px/1.5 Arial, 'Microsoft YaHei', sans-serif; color:#edf2eb; background:#243e34;
        border:1px solid #436052; border-radius:7px; box-shadow:0 4px 15px rgba(17,43,31,.13); }
      @media(max-width:640px) {
        .pistil-plate-svg .pistil-sample-label { font-size:22px; }
        .pistil-plate-svg .pistil-key-focus, .pistil-plate-svg .pistil-label-field { transform:scaleX(1.3); transform-box:fill-box; transform-origin:center; }
      }
      .pistil-tooltip[hidden] { display:none; }
      .pistil-tooltip strong { font-size:13px; display:block; color:#fff; margin-bottom:3px; }
      .pistil-tooltip span { display:block; font-variant-numeric:tabular-nums; white-space:normal; }
    `;
    document.head.append(style);
  }

  function makeSpecimen(shape, x, sampleName, raw, mapped, config, interactive) {
    const outline = svgNode(shape.tag, {
      class: 'pistil-specimen-outline',
      [shape.tag === 'path' ? 'd' : 'points']: shape.geom,
      transform: `translate(${x - shape.center * scale} ${sampleBaseline - 149 * scale}) scale(${scale})`,
      fill: interactive ? config.color(mapped, config.max) : config.colors[config.sampleNames.indexOf(sampleName)],
      stroke: ink, 'stroke-width': 0.77, 'stroke-linejoin': 'round', 'stroke-linecap': 'round',
      ['data-' + config.unit.toLowerCase()]: Number.isFinite(raw) ? raw : 'NA'
    });
    const group = svgNode('g', {'data-sample': sampleName});
    if (interactive) {
      group.setAttribute('class', 'pistil-interactive');
      group.setAttribute('tabindex', '0');
      group.setAttribute('role', 'button');
      group.setAttribute('aria-pressed', 'false');
      group.setAttribute('aria-label', `${sampleName}，${config.gene}，${config.unit} ${raw ?? 'NA'}，${unit(config)} ${transformedLabel(mapped)}`);
      group.append(svgNode('rect', {
        x:x-51, y:7, width:102, height:217, rx:4,
        fill:'transparent', 'pointer-events':'all', 'aria-hidden':'true'
      }));
    } else {
      group.setAttribute('id', 'sample-' + (config.sampleNames.indexOf(sampleName) + 1));
      group.append(svgNode('title', {}, `${sampleName} · ${config.gene} · ${raw ?? 'NA'} ${config.unit}`));
    }
    group.append(outline);
    if (interactive) {
      group.append(svgNode('rect', {
        class:'pistil-label-field', x:x-25, y:196, width:50, height:25, rx:12.5, fill:'#e8eee8', 'aria-hidden':'true'
      }));
      group.append(svgNode('rect', {
        class:'pistil-key-focus', x:x-26, y:195, width:52, height:27, rx:13.5,
        fill:'none', stroke:'#386950', 'stroke-width':1.4, 'aria-hidden':'true'
      }));
    }
    group.append(svgNode('text', {
      class:'pistil-sample-label',x, y:213.5, 'font-family':textFont, 'font-size':14,
      'font-weight':600, 'text-anchor':'middle', fill:'#53635a'
    }, sampleName));
    return group;
  }

  function setTooltip(host, tip, anchor, i, config, pointer) {
    const raw = config.values[i];
    const details = [
      ['strong', `${config.gene} · ${config.sampleNames[i]}`],
      ['span', `${config.unit}　${Number.isFinite(raw) ? String(raw) : 'NA'}`],
      ['span', `${unit(config)}　${transformedLabel(config.transformed[i])}`]
    ];
    tip.replaceChildren(...details.map(([tag, label]) => {
      const e = document.createElement(tag);
      e.textContent = label;
      return e;
    }));
    tip.hidden = false;
    const hostBox = host.getBoundingClientRect();
    const shapeBox = anchor.getBoundingClientRect();
    const px = (pointer ? pointer.clientX : (shapeBox.left + shapeBox.right) / 2) - hostBox.left;
    const py = (pointer ? pointer.clientY : shapeBox.top + 8) - hostBox.top;
    const tipWidth = tip.offsetWidth;
    const tipHeight = tip.offsetHeight;
    const left = Math.max(3, Math.min(host.clientWidth - tipWidth - 3, px + 12));
    const top = py - tipHeight - 12 >= 3 ? py - tipHeight - 12 :
      Math.min(Math.max(3, host.clientHeight - tipHeight - 3), Math.max(3, py + 12));
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  }

  function markSample(i) {
    interactiveGroups.forEach((group, n) => {
      const selected = Number(group.dataset.sampleIndex ?? n) === i;
      group.setAttribute('data-selected', selected);
      group.setAttribute('aria-pressed', selected);
    });
  }

  function wireSample(group, i, host, tooltip, config) {
    const outline = group.querySelector('.pistil-specimen-outline') || group;
    const show = event => setTooltip(host, tooltip, outline, i, config, event);
    const hide = () => { tooltip.hidden = true; };
    const choose = () => {
      markSample(i);
      if (config.selectSample) config.selectSample(i);
    };
    group.addEventListener('pointerenter', e => show(e));
    group.addEventListener('pointermove', e => show(e));
    group.addEventListener('pointerleave', hide);
    group.addEventListener('focus', () => show(null));
    group.addEventListener('blur', hide);
    group.addEventListener('click', e => {
      choose();
      show(e.detail ? e : null);
    });
    group.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        choose();
        show(null);
        return;
      }
      if (e.key === 'Escape') { hide(); return; }
      const last = interactiveGroups.length - 1, at = interactiveGroups.indexOf(group);
      const next = {ArrowLeft: Math.max(0,at-1), ArrowRight: Math.min(last,at+1), Home:0, End:last}[e.key];
      if (next !== undefined) {
        e.preventDefault();
        interactiveGroups[next].focus();
      }
    });
  }

  function draw(config) {
    current = exportSnapshot(config);
    const host = document.getElementById('figure-stage');
    installStyle();
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    const chart = svgNode('svg', {
      class:'pistil-plate-svg', viewBox:`0 0 ${width} ${height}`, role:'group',
      'aria-label': `${config.gene} ${config.unit} 表达图`,
      preserveAspectRatio:'xMidYMid meet'
    });
    const tooltip = document.createElement('div');
    tooltip.className = 'pistil-tooltip';
    tooltip.setAttribute('role', 'tooltip');
    tooltip.hidden = true;
    host.replaceChildren(chart, tooltip);
    if (current.template) {
      const scene = window.EfpTemplate.render(current.template,current,{prefix:'screen-'+(++idCounter)});
      scene.setAttribute('class','template-scene');
      scene.removeAttribute('width'); scene.removeAttribute('height');
      scene.setAttribute('role','group');
      scene.setAttribute('aria-label',current.gene+' · '+current.templateName);
      host.replaceChildren(scene,tooltip);
      const positions = new Map(current.sampleNames.map((name,i)=>[name,i]));
      interactiveGroups = Array.from(scene.querySelectorAll('[data-sample]')).filter(n=>positions.has(n.getAttribute('data-sample')));
      interactiveGroups.forEach(group=>{
        const name=group.getAttribute('data-sample'),i=positions.get(name);
        group.dataset.sampleIndex=i;group.classList.add('pistil-interactive','template-region');
        group.setAttribute('role','button'); group.setAttribute('tabindex','0'); group.setAttribute('aria-pressed','false');
        group.setAttribute('aria-label',name+' · '+current.gene+' · '+unit(current)+' '+transformedLabel(current.transformed[i]));
        wireSample(group,i,host,tooltip,config);
      });
      return;
    }
    const shapes = config.shapes;
    interactiveGroups = shapes.map((shape,i) => {
      const x = specimenPosition(shape, shapes);
      const group = makeSpecimen(shape, x, config.sampleNames[i], config.values[i], config.transformed[i], config, true);
      chart.append(group);
      wireSample(group, i, host, tooltip, config);
      return group;
    });
  }

  function templatePanel(config,x,y,w,h,prefix) {
    const scope=prefix+'-'+(++idCounter);
    const scene=window.EfpTemplate.render(config.template,config,{prefix:scope});
    const [vx,vy,vw,vh]=config.template.viewBox;
    const factor=Math.min(w/vw,h/vh);
    const tx=x+(w-factor*vw)/2-vx*factor,ty=y+(h-factor*vh)/2-vy*factor;
    const container=svgNode('g',{'data-custom-template':config.templateName,transform:`translate(${tx} ${ty}) scale(${factor})`});
    // The normalized template's outer svg has no painted geometry of its own.
    const content=svgNode('g');
    for (const a of scene.attributes) {
      if (!['width','height','x','y','viewBox','preserveAspectRatio','xmlns','version','role','aria-label'].includes(a.name)) content.setAttributeNS(a.namespaceURI,a.name,a.value);
    }
    while(scene.firstChild)content.append(scene.firstChild);
    const clipId='efp-viewport-'+scope;
    const defs=svgNode('defs'),clip=svgNode('clipPath',{id:clipId});
    clip.append(svgNode('rect',{x:vx,y:vy,width:vw,height:vh}));defs.append(clip);
    const clipped=svgNode('g',{'clip-path':'url(#'+clipId+')'});clipped.append(content);
    container.append(defs,clipped);
    return container;
  }

  function serialize(config) {
    const shapes = config.shapes;
    const scopeName = config.scopeLabel;
    const tpl = config.template;
    const insetH = tpl ? Math.max(130,Math.min(760,808*tpl.viewBox[3]/tpl.viewBox[2])) : 0;
    const chartBottom = tpl ? Math.ceil(67+insetH) : 266;
    const figureHeight = chartBottom + 86;
    const widthMM=180*config.sizePercent/100;
    const svg = svgNode('svg', {version:'1.1',width:widthMM+'mm',height:(widthMM*figureHeight/880)+'mm',viewBox:'0 0 880 '+figureHeight,'font-family':textFont});
    svg.append(svgNode('title', {}, `${config.gene} · ${config.templateName} · ${unit(config)}`));
    svg.append(svgNode('desc', {}, `原始单位 ${config.unit}。填色使用 ${unit(config)}，${scopeName}。灰色表示未测值。样本为 ${config.sampleNames.join('、')}。`));
    svg.append(svgNode('metadata', {}, JSON.stringify({
      gene:config.gene, template:config.templateName, matrix:config.matrixName, rawUnit:config.unit, colorUnit:unit(config),
      scaleScope:config.scope,transform:config.transform,normalization:config.mode,method:config.method, colorDomain:config.domain, colorAnchors:config.palette,
      regions:tpl ? tpl.mapping : undefined, sourceColorKey:sourceColorKey(tpl),
      samples:config.sampleNames.map((name,i) => ({
        name, [config.unit]:config.values[i], inputValue:config.inputValues[i],mappedValue:config.transformed[i]
      }))
    })));
    svg.append(svgNode('rect', {x:0,y:0,width:880,height:figureHeight,fill:'#ffffff'}));
    const geneHeading = svgNode('text', {x:36,y:39,'font-size':26,'font-weight':700,fill:ink}, config.gene);
    // Keep very long IDs fully visible and preserve the exact string in metadata.
    const ruler = document.createElement('canvas').getContext('2d');
    ruler.font='bold 26px '+textFont;
    if(ruler.measureText(config.gene).width>(tpl?805:640)){geneHeading.setAttribute('textLength',tpl?805:640);geneHeading.setAttribute('lengthAdjust','spacingAndGlyphs');}
    svg.append(geneHeading);
    if(tpl){
      const fitted=templatePanel(config,36,52,808,insetH,'single-'+(++idCounter));
      svg.append(fitted);
    }else{
      svg.append(svgNode('text', {x:844,y:38,'font-size':15,'text-anchor':'end',fill:'#55665b'},config.templateName));
      const plot = svgNode('g', {id:'specimens',transform:'translate(0 37)'});
      shapes.forEach((shape,i) => {
        plot.append(makeSpecimen(shape, specimenPosition(shape, shapes), config.sampleNames[i], config.values[i], config.transformed[i], config, false));
      });
      svg.append(plot);
    }
    const legend = svgNode('g',{transform:`translate(0 ${chartBottom-266})`});
    svg.append(legend);
    legend.append(svgNode('line', {x1:36,x2:844,y1:266,y2:266,stroke:'#ced7cc','stroke-width':1}));
    legend.append(svgNode('text', {x:36,y:298,'font-size':15,'font-weight':600,fill:ink},unit(config)));
    legend.append(svgNode('text', {x:36,y:322,'font-size':13,fill:'#55665b'},scopeName+(config.method!=='none'?' · '+config.inputLabel:'')));
    const defs = svgNode('defs');
    const ramp = svgNode('linearGradient', {id:'fpkm-color-scale',x1:'0%',y1:'0%',x2:'100%',y2:'0%'});
    config.palette.forEach((hex, i) => {
      ramp.append(svgNode('stop', {offset:i/(config.palette.length - 1),'stop-color':config.max === config.min ? config.palette[0] : hex}));
    });
    defs.append(ramp);
    legend.append(defs);
    legend.append(svgNode('rect', {x:294,y:291,width:532,height:10,fill:'url(#fpkm-color-scale)',stroke:'#98a497','stroke-width':0.65}));
    const ticks = config.max > config.min ? [0,0.25,0.5,0.75,1] : [0];
    ticks.forEach(t => {
      const x = 294 + t*532;
      legend.append(svgNode('line', {x1:x,y1:301,x2:x,y2:306,stroke:'#647468','stroke-width':0.85}));
      legend.append(svgNode('text', {x,y:324,'text-anchor':'middle','font-size':13,fill:ink},legendTick((1-t)*config.min+t*config.max)));
    });
    if (config.values.some(value => value === null)) {
      legend.append(svgNode('rect', {x:187,y:287,width:12,height:12,rx:1,fill:config.missing,stroke:'#98a497','stroke-width':0.65}));
      legend.append(svgNode('text', {x:205,y:298,'font-size':13,fill:ink}, 'NA'));
    }
    window.EfpCanvas.fit(svg,config.artboard);
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(svg);
  }

  function saveSVG() {
    if (!current) return;
    const config = current;
    const blob = new Blob([serialize(config)], {type:'image/svg+xml;charset=utf-8'});
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = filename(config);
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  window.PistilExport = Object.freeze({snapshot:exportSnapshot, serialize, filename, portableStem, templatePanel, sourceColorKey});
  window.drawPistilFigure = draw;
  window.markPistilSample = markSample;
  window.savePistilSVG = saveSVG;
})();
