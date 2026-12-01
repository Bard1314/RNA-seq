/* Vector PDF exporter for the SVG primitives used by eFP Studio.
   The paths for repeated organs are shared PDF form objects. Fonts for unusual
   sample labels are created on demand from the browser's local glyphs. */
(() => {
  'use strict';
  const encoder = new TextEncoder();
  const num = value => String(Math.round(value * 1e5) / 1e5 || 0);
  const numbers = value => (String(value || '').match(/[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/ig) || []).map(Number);
  const pt = value => {
    const match = /^\s*([\d.e+\-]+)\s*(mm|cm|in|pt|pc|px)?\s*$/i.exec(value || '');
    return match ? +match[1] * ({mm:72/25.4,cm:72/2.54,in:72,pt:1,pc:12,px:0.75}[match[2]] || .75) : 0;
  };
  const and = (x, y) => num(x) + ' ' + num(y);
  const ref = id => id + ' 0 R';

  class PdfDocument {
    constructor() { this.objects = [null]; }
    reserve() { this.objects.push(null); return this.objects.length - 1; }
    add(text) { const id=this.reserve(); this.objects[id]=text; return id; }
    stream(text, options = '') {
      return this.add({bytes:encoder.encode(text),options});
    }
    async finish(catalog) {
      const chunks=[], offsets=[0];
      let length=0;
      const append=data=>{
        const bytes=typeof data==='string'?encoder.encode(data):data;
        chunks.push(bytes); length+=bytes.length;
      };
      append('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n');
      for (let id=1;id<this.objects.length;id++) {
        offsets.push(length); append(id+' 0 obj\n');
        const object=this.objects[id];
        if (typeof object==='string') append(object);
        else {
          let {bytes,options}=object;
          if (bytes.length>430 && typeof CompressionStream==='function') {
            const pipe=new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
            const compressed=new Uint8Array(await new Response(pipe).arrayBuffer());
            if(compressed.length<bytes.length){bytes=compressed;options+=' /Filter /FlateDecode';}
          }
          append('<< /Length '+bytes.length+' '+options+' >>\nstream\n');
          append(bytes); append('\nendstream');
        }
        append('\nendobj\n');
      }
      const xref=length;
      append('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
      offsets.slice(1).forEach(pos=>append(String(pos).padStart(10,'0')+' 00000 n \n'));
      append('trailer\n<< /Size '+offsets.length+' /Root '+ref(catalog)+' >>\nstartxref\n'+xref+'\n%%EOF\n');
      return new Blob(chunks,{type:'application/pdf'});
    }
  }

  let colorContext=null;
  function rgb(value) {
    if (!value || value==='none' || value==='transparent') return null;
    let hex=value.replace(/^#/,'');
    if (/^[0-9a-f]{3}$/i.test(hex)) hex=hex.split('').map(c=>c+c).join('');
    if (/^[0-9a-f]{6}$/i.test(hex)) return [0,2,4].map(i=>num(parseInt(hex.slice(i,i+2),16)/255)).join(' ');
    if (/^rgb\(/i.test(value)) return numbers(value).slice(0,3).map(n=>num(n/255)).join(' ');
    // Use the browser's own CSS color parser for named colors from imported SVGs.
    if (!colorContext) colorContext=document.createElement('canvas').getContext('2d');
    colorContext.fillStyle='#000000';colorContext.fillStyle=value;
    const normalized=colorContext.fillStyle;
    return normalized!==value && /^#[0-9a-f]{6}$/i.test(normalized) ? rgb(normalized) : '0 0 0';
  }

  function matrixFor(list) {
    const out=[];
    for (const match of (list||'').matchAll(/([a-zA-Z]+)\s*\(([^)]*)\)/g)) {
      const [a=0,b=0,c=0,d=0,e=0,f=0]=numbers(match[2]);
      let m;
      switch(match[1]){
        case 'translate': m=[1,0,0,1,a,b];break;
        case 'scale': m=[a,0,0,numbers(match[2]).length>1?b:a,0,0];break;
        case 'skewX': m=[1,0,Math.tan(a*Math.PI/180),1,0,0];break;
        case 'skewY': m=[1,Math.tan(a*Math.PI/180),0,1,0,0];break;
        case 'matrix': m=[a,b,c,d,e,f];break;
        case 'rotate': {
          const rad=a*Math.PI/180,co=Math.cos(rad),si=Math.sin(rad);
          m=[co,si,-si,co,b-b*co+c*si,c-b*si-c*co];break;
        }
        default: throw Error('PDF 无法识别 SVG 变换 '+match[1]);
      }
      out.push(m.map(num).join(' ')+' cm');
    }
    return out;
  }

  // SVG endpoint arcs become ordinary cubic Bézier segments in PDF coordinates.
  function arcCommands(x,y,rx,ry,angle,large,sweep,endX,endY) {
    if(x===endX&&y===endY)return [];
    rx=Math.abs(rx);ry=Math.abs(ry);
    if(!rx||!ry)return [and(endX,endY)+' l'];
    const phi=angle*Math.PI/180,co=Math.cos(phi),si=Math.sin(phi);
    const dx=(x-endX)/2,dy=(y-endY)/2,px=co*dx+si*dy,py=-si*dx+co*dy;
    const norm=(px/rx)**2+(py/ry)**2;
    if(norm>1){const factor=Math.sqrt(norm);rx*=factor;ry*=factor;}
    const k=(large===sweep?-1:1)*Math.sqrt(Math.max(0,(rx*ry)**2-(rx*py)**2-(ry*px)**2) / ((rx*py)**2+(ry*px)**2));
    const cpx=k*rx*py/ry,cpy=-k*ry*px/rx;
    const cx=(x+endX)/2+co*cpx-si*cpy,cy=(y+endY)/2+si*cpx+co*cpy;
    const start=Math.atan2((py-cpy)/ry,(px-cpx)/rx),end=Math.atan2((-py-cpy)/ry,(-px-cpx)/rx);
    let span=end-start;
    if(sweep&&span<0)span+=2*Math.PI;
    if(!sweep&&span>0)span-=2*Math.PI;
    const count=Math.max(1,Math.ceil(Math.abs(span)/(Math.PI/2))),step=span/count;
    const position=(ux,uy)=>[cx+co*rx*ux-si*ry*uy,cy+si*rx*ux+co*ry*uy];
    const out=[];
    for(let i=0;i<count;i++){
      const a=start+i*step,b=a+step,ka=4/3*Math.tan(step/4);
      const ca=Math.cos(a),sa=Math.sin(a),cb=Math.cos(b),sb=Math.sin(b);
      out.push([...position(ca-ka*sa,sa+ka*ca),...position(cb+ka*sb,sb-ka*cb),...position(cb,sb)].map(num).join(' ')+' c');
    }
    return out;
  }

  function pathData(value) {
    const tokens=value.match(/[a-df-z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/ig)||[];
    const out=[];
    let i=0,cmd='',x=0,y=0,startX=0,startY=0,prev='',cx=0,cy=0;
    const isCommand=v=>/^[a-z]$/i.test(v||'');
    while(i<tokens.length) {
      if(isCommand(tokens[i]))cmd=tokens[i++];
      const upper=cmd.toUpperCase(),relative=upper!==cmd;
      if(upper==='Z'){out.push('h');x=startX;y=startY;prev='Z';cmd='';continue;}
      const count={M:2,L:2,H:1,V:1,C:6,S:4,Q:4,T:2,A:7}[upper];
      if(!count||i+count>tokens.length||isCommand(tokens[i]))throw Error('PDF 路径不受支持：'+upper);
      const args=tokens.slice(i,i+count).map(Number);i+=count;
      const xx=k=>args[k]+(relative?x:0), yy=k=>args[k]+(relative?y:0);
      let endX=x,endY=y;
      if(upper==='M'||upper==='L'||upper==='H'||upper==='V') {
        if(upper!=='V')endX=xx(0);
        if(upper!=='H')endY=yy(upper==='V'?0:1);
        out.push(and(endX,endY)+(upper==='M'?' m':' l'));
        if(upper==='M'){startX=endX;startY=endY;cmd=relative?'l':'L';}
      }else if(upper==='A'){
        endX=xx(5);endY=yy(6);
        out.push(...arcCommands(x,y,args[0],args[1],args[2],Boolean(args[3]),Boolean(args[4]),endX,endY));
      }else{
        endX=xx(count-2);endY=yy(count-1);
        if(upper==='C'||upper==='S'){
          const c1x=upper==='C'?xx(0):('CS'.includes(prev)&&prev?2*x-cx:x);
          const c1y=upper==='C'?yy(1):('CS'.includes(prev)&&prev?2*y-cy:y);
          cx=xx(count-4);cy=yy(count-3);
          out.push([c1x,c1y,cx,cy,endX,endY].map(num).join(' ')+' c');
        }else{
          cx=upper==='Q'?xx(0):('QT'.includes(prev)&&prev?2*x-cx:x);
          cy=upper==='Q'?yy(1):('QT'.includes(prev)&&prev?2*y-cy:y);
          out.push([x+(cx-x)*2/3,y+(cy-y)*2/3,endX+(cx-endX)*2/3,endY+(cy-endY)*2/3,endX,endY].map(num).join(' ')+' c');
        }
      }
      x=endX;y=endY;prev=upper;
    }
    return out.join('\n');
  }

  function rectPath(x,y,w,h,rx,ry) {
    if(!rx||!ry)return [x,y,w,h].map(num).join(' ')+' re';
    rx=Math.min(rx,w/2);ry=Math.min(ry,h/2);
    const k=.55228475, r=x+w, b=y+h;
    return [
      and(x+rx,y)+' m',and(r-rx,y)+' l',
      [r-rx+k*rx,y,r,y+ry-k*ry,r,y+ry].map(num).join(' ')+' c',
      and(r,b-ry)+' l',[r,b-ry+k*ry,r-rx+k*rx,b,r-rx,b].map(num).join(' ')+' c',
      and(x+rx,b)+' l',[x+rx-k*rx,b,x,b-ry+k*ry,x,b-ry].map(num).join(' ')+' c',
      and(x,y+ry)+' l',[x,y+ry-k*ry,x+rx-k*rx,y,x+rx,y].map(num).join(' ')+' c','h'
    ].join('\n');
  }

  // Marching squares over antialiased glyph coverage gives a single scalable
  // outline with holes (even-odd winding). These paths are embedded as Unicode
  // Type 3 glyphs, so labels remain searchable even on machines without CJK fonts.
  function glyphOutline(ch,bold,ctx) {
    const em=160;
    const css=(bold?'bold ':'')+em+'px Arial, "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';
    ctx.font=css;
    const m=ctx.measureText(ch), left=Math.max(0,Math.ceil(m.actualBoundingBoxLeft))+2;
    const base=Math.max(0,Math.ceil(m.actualBoundingBoxAscent))+3;
    const w=Math.max(4,left+Math.ceil(m.actualBoundingBoxRight)+3);
    const h=Math.max(4,base+Math.ceil(m.actualBoundingBoxDescent)+3);
    const advance=Math.round(m.width*1000/em);
    ctx.canvas.width=w;ctx.canvas.height=h;ctx.font=css;ctx.fillText(ch,left,base);
    const pix=ctx.getImageData(0,0,w,h).data;
    const graph=new Map(), points=new Map();
    function edge(key,x,y,vA,vB,isVertical) {
      if(!points.has(key)){
        const t=(127.5-vA)/(vB-vA);
        points.set(key,[x+(isVertical?0:t),y+(isVertical?t:0)]);
      }
      return key;
    }
    function join(a,b) {
      if(!graph.has(a))graph.set(a,[]);if(!graph.has(b))graph.set(b,[]);
      graph.get(a).push(b);graph.get(b).push(a);
    }
    for(let y=0;y<h-1;y++)for(let x=0;x<w-1;x++){
      const i=y*w+x, a=pix[4*i+3], b=pix[4*(i+1)+3], c=pix[4*(i+w+1)+3], d=pix[4*(i+w)+3];
      if((a>127)===(b>127)&&(a>127)===(c>127)&&(a>127)===(d>127))continue;
      const es=[];
      if((a>127)!==(b>127))es.push(edge(i*2,x,y,a,b,false));
      if((b>127)!==(c>127))es.push(edge((i+1)*2+1,x+1,y,b,c,true));
      if((d>127)!==(c>127))es.push(edge((i+w)*2,x,y+1,d,c,false));
      if((a>127)!==(d>127))es.push(edge(i*2+1,x,y,a,d,true));
      if(es.length===2)join(es[0],es[1]);
      else if(((a+b+c+d)/4>127)===(a>127)){join(es[0],es[1]);join(es[2],es[3]);}
      else{join(es[0],es[3]);join(es[1],es[2]);}
    }
    const scale=1000/em;
    const fmt=p=>and(Math.round((p[0]-left)*scale),Math.round((base-p[1])*scale));
    const done=new Set(), outlines=[];
    for(const start of graph.keys()){
      if(done.has(start))continue;
      let id=start,prev=-1;const ring=[];
      while(!done.has(id)) {
        done.add(id);ring.push(points.get(id));
        const neighbors=graph.get(id), n=neighbors[0]===prev?neighbors[1]:neighbors[0];
        prev=id;id=n;
      }
      if(ring.length<3)continue;
      // Eliminate almost-collinear points while retaining counter shapes.
      const reduced=[ring[0]];
      for(let k=1;k<ring.length-1;k++){
        const [ax,ay]=reduced[reduced.length-1],[bx,by]=ring[k],[cx,cy]=ring[k+1];
        const cross=Math.abs((bx-ax)*(cy-ay)-(by-ay)*(cx-ax));
        if(cross>.09*Math.hypot(cx-ax,cy-ay)||Math.hypot(bx-ax,by-ay)>8)reduced.push(ring[k]);
      }
      reduced.push(ring[ring.length-1]);
      outlines.push(fmt(reduced[0])+' m',...reduced.slice(1).map(p=>fmt(p)+' l'),'h');
    }
    const box=[-left*scale,(base-h)*scale,(w-left)*scale,base*scale].map(Math.round);
    const commands=[advance,0,...box].join(' ')+' d1\n'+outlines.join('\n')+'\nf*';
    return {advance,box,commands};
  }

  const asciiWidths=[
    [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584],
    [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584]
  ];
  const hex2=n=>n.toString(16).padStart(2,'0');
  function utf16(ch) {return Array.from({length:ch.length},(_,i)=>ch.charCodeAt(i).toString(16).padStart(4,'0')).join('');}
  class Fonts {
    constructor(pdf) {
      this.pdf=pdf;this.chars=new Map();this.banks=[[],[]];this.all={};
      for(let i=0;i<2;i++)this.all['F'+i]=pdf.add('<< /Type /Font /Subtype /Type1 /Encoding /WinAnsiEncoding /BaseFont /Helvetica'+(i?'-Bold':'')+' >>');
      this.ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
    }
    glyph(ch,bold) {
      const n=ch.codePointAt(0),style=bold?1:0;
      if(n>=32&&n<=126)return {font:'F'+style,width:asciiWidths[style][n-32],code:hex2(n)};
      const key=style+ch;if(this.chars.has(key))return this.chars.get(key);
      const banks=this.banks[style];let bank=banks[banks.length-1];
      if(!bank||bank.glyphs.length===254){bank={name:'U'+style+'_'+banks.length,glyphs:[]};banks.push(bank);}
      const g=glyphOutline(ch,bold,this.ctx),id=bank.glyphs.length+1;
      bank.glyphs.push({ch,...g});
      const char={font:bank.name,width:g.advance,code:hex2(id)};this.chars.set(key,char);return char;
    }
    embed() {
      for(const banks of this.banks)for(const bank of banks){
        const gs=bank.glyphs, pairs=[],difference=[],procedures=[],widths=[];
        let box=[0,0,0,0];
        gs.forEach((g,i)=>{
          const name='/g'+(i+1);difference.push(name);widths.push(g.advance);
          procedures.push(name+' '+ref(this.pdf.stream(g.commands)));
          pairs.push('<'+hex2(i+1)+'> <'+utf16(g.ch)+'>');
          box=box.map((v,j)=>(j<2?Math.min:Math.max)(v,g.box[j]));
        });
        const chunks=[];
        for(let i=0;i<pairs.length;i+=80){const p=pairs.slice(i,i+80);chunks.push(p.length+' beginbfchar\n'+p.join('\n')+'\nendbfchar');}
        const cmap='/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /'+bank.name+' def\n/CMapType 2 def\n1 begincodespacerange\n<00> <FF>\nendcodespacerange\n'+chunks.join('\n')+'\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend';
        const toUnicode=this.pdf.stream(cmap);
        this.all[bank.name]=this.pdf.add('<< /Type /Font /Subtype /Type3 /Name /'+bank.name+' /FontBBox ['+box.join(' ')+'] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << '+procedures.join(' ')+' >> /Encoding << /Type /Encoding /Differences [1 '+difference.join(' ')+'] >> /FirstChar 1 /LastChar '+gs.length+' /Widths ['+widths.join(' ')+'] /Resources << >> /ToUnicode '+ref(toUnicode)+' >>');
      }
    }
  }

  function dictionary(entries) {
    return '<< '+Object.entries(entries).map(([k,id])=>'/'+k+' '+ref(id)).join(' ')+' >>';
  }

  function getGradient(pdf,gradient,resources,cache) {
    const fraction=(v,def)=>v==null?def:parseFloat(v)/(String(v).endsWith('%')?100:1);
    const coords=['x1','y1','x2','y2'].map((a,i)=>fraction(gradient.getAttribute(a),i===2?1:0));
    const stops=Array.from(gradient.children).map(s=>({
      at:fraction(s.getAttribute('offset'),0),
      color:rgb(s.getAttribute('stop-color')||'#000')
    }));
    const key=JSON.stringify([coords,stops]);
    if(cache.has(key))return cache.get(key);
    if(stops.length<2)throw Error('PDF 色带至少需要两个颜色');
    const functions=stops.slice(1).map((s,i)=>'<< /FunctionType 2 /Domain [0 1] /C0 ['+stops[i].color+'] /C1 ['+s.color+'] /N 1 >>');
    const fn=functions.length===1?functions[0]:'<< /FunctionType 3 /Domain [0 1] /Functions ['+functions.join(' ')+'] /Bounds ['+stops.slice(1,-1).map(s=>num(s.at)).join(' ')+'] /Encode ['+functions.map(()=>'0 1').join(' ')+'] >>';
    const id=pdf.add('<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords ['+coords.map(num).join(' ')+'] /Function '+fn+' /Extend [true true] >>');
    const name='S'+cache.size;resources[name]=id;cache.set(key,name);return name;
  }

  function drawText(node,style,fonts) {
    const text=node.textContent||'';
    if(!text)return '';
    const size=parseFloat(style['font-size'])||12, bold=style['font-weight']==='bold'||Number(style['font-weight'])>=600;
    const chars=Array.from(text,ch=>fonts.glyph(ch,bold));
    const natural=chars.reduce((sum,ch)=>sum+ch.width*size/1000,0);
    const target=parseFloat(node.getAttribute('textLength'))||natural;
    if(!natural)return '';
    const anchor=style['text-anchor'], x=parseFloat(node.getAttribute('x')||0)-(anchor==='middle'?target/2:anchor==='end'?target:0);
    const y=parseFloat(node.getAttribute('y')||0);
    const groups=[];
    for(const ch of chars){
      const last=groups[groups.length-1];if(last&&last.font===ch.font)last.encoded+=ch.code;
      else groups.push({font:ch.font,encoded:ch.code});
    }
    return 'BT\n'+num(target/natural)+' 0 0 -1 '+and(x,y)+' Tm\n'+
      groups.map(g=>'/'+g.font+' '+num(size)+' Tf <'+g.encoded+'> Tj').join('\n')+'\nET';
  }

  function renderPage(svg,env) {
    const {pdf,fonts,formIds,formNames,shadeIds,shadeNames}=env;
    const [left=0,top=0,vw=0,vh=0]=numbers(svg.getAttribute('viewBox'));
    const width=pt(svg.getAttribute('width'))||vw*.75, height=pt(svg.getAttribute('height'))||vh*.75;
    if(!(width>0&&height>0&&vw>0&&vh>0))throw Error('PDF 图形尺寸无效');
    // ISO 32000 pages are limited to 14,400 default units in either direction.
    const userUnit=Math.max(1,Math.ceil(Math.max(width,height)/14400));
    if(userUnit>75000)throw Error('PDF 图版过长，请分批导出。');
    const w=width/userUnit,h=height/userUnit;
    const commands=['q',[w/vw,0,0,-h/vh,-left*w/vw,h+top*h/vh].map(num).join(' ')+' cm'];
    const gradients=new Map(Array.from(svg.querySelectorAll('linearGradient'),g=>[g.id,g]));
    const clips=new Map(Array.from(svg.querySelectorAll('clipPath'),c=>[c.id,c]));
    const inherited=['fill','stroke','stroke-width','stroke-linecap','stroke-linejoin','fill-rule','font-size','font-weight','text-anchor','stroke-dasharray','stroke-dashoffset'];
    function visit(node,parentStyle) {
      const tag=node.localName;
      if(!['svg','g','text','path','polygon','polyline','line','rect','circle','ellipse'].includes(tag))return;
      const style={...parentStyle};
      for(const key of inherited)if(node.hasAttribute(key))style[key]=node.getAttribute(key);
      const n=key=>parseFloat(node.getAttribute(key))||0;
      const m=matrixFor(node.getAttribute('transform'));
      const clipMatch=/^url\(\s*['"]?#([^'")\s]+)['"]?\s*\)$/.exec(node.getAttribute('clip-path') || '');
      const clipRect=clipMatch && clips.get(clipMatch[1])?.firstElementChild;
      if(clipRect)m.push(rectPath(...['x','y','width','height','rx','ry'].map(k=>parseFloat(clipRect.getAttribute(k))||0)),'W n');
      if(tag==='svg'||tag==='g'){
        if(m.length)commands.push('q',...m);
        for(const child of node.children)visit(child,style);
        if(m.length)commands.push('Q');
        return;
      }
      commands.push('q',...m);
      let fill=tag==='line'?null:rgb(style.fill), stroke=rgb(style.stroke);
      if(fill)commands.push(fill+' rg');
      if(stroke){
        commands.push(stroke+' RG',num(parseFloat(style['stroke-width']||1))+' w',
          ({round:1,square:2}[style['stroke-linecap']]||0)+' J',
          ({round:1,bevel:2}[style['stroke-linejoin']]||0)+' j');
        if(style['stroke-dasharray']&&style['stroke-dasharray']!=='none')commands.push('['+numbers(style['stroke-dasharray']).map(num).join(' ')+'] '+num(parseFloat(style['stroke-dashoffset'])||0)+' d');
      }
      const even=style['fill-rule']==='evenodd'?'*':'';
      const paint=fill&&stroke?'B'+even:fill?'f'+even:stroke?'S':'n';
      if(tag==='text'){
        if(fill)commands.push(drawText(node,style,fonts));
      }else if(tag==='rect'){
        const x=n('x'),y=n('y'),rw=n('width'),rh=n('height');
        const path=rectPath(x,y,rw,rh,n('rx')||n('ry'),n('ry')||n('rx'));
        const match=/^url\(\s*['"]?#([^'")\s]+)['"]?\s*\)$/.exec(style.fill);
        if(match&&gradients.has(match[1])){
          const name=getGradient(pdf,gradients.get(match[1]),shadeIds,shadeNames);
          commands.push('q',path,'W n',[rw,0,0,rh,x,y].map(num).join(' ')+' cm','/'+name+' sh','Q');
          if(stroke)commands.push(path,'S');
        }else commands.push(path,paint);
      }else if(tag==='circle'||tag==='ellipse'){
        const cx=n('cx'),cy=n('cy'),rx=tag==='circle'?n('r'):n('rx'),ry=tag==='circle'?n('r'):n('ry');
        if(rx>0&&ry>0)commands.push(rectPath(cx-rx,cy-ry,2*rx,2*ry,rx,ry),paint);
      }else if(tag==='line'){
        commands.push(and(n('x1'),n('y1'))+' m',and(n('x2'),n('y2'))+' l',paint);
      }else{
        const data=node.getAttribute(tag==='path'?'d':'points')||'';
        const key=tag+'/'+paint+'/'+data;
        let name=formNames.get(key);
        if(!name){
          let geometry;
          if(tag==='path')geometry=pathData(data);
          else{
            const coords=numbers(data),parts=[];
            for(let i=0;i+1<coords.length;i+=2)parts.push(and(coords[i],coords[i+1])+(i?' l':' m'));
            if(tag==='polygon')parts.push('h');
            geometry=parts.join('\n');
          }
          // Expand the local clip to include the entire template and its strokes.
          name='P'+formNames.size;
          const bbox='[-100000 -100000 100000 100000]';
          formIds[name]=pdf.stream(geometry+'\n'+paint,'/Type /XObject /Subtype /Form /BBox '+bbox+' /Resources << >>');
          formNames.set(key,name);
        }
        commands.push('/'+name+' Do');
      }
      commands.push('Q');
    }
    visit(svg,{fill:'#000',stroke:'none','font-size':'12'});
    commands.push('Q');
    return {w,h,userUnit,content:pdf.stream(commands.join('\n'))};
  }

  function getSVG(input){
    const svg=typeof input==='string'?new DOMParser().parseFromString(input,'image/svg+xml').documentElement:input;
    if(!svg||svg.localName!=='svg')throw Error('PDF 需要有效的 SVG 图形。');
    return svg;
  }

  // Advanced SVG features are delegated to the browser's native SVG-to-print
  // renderer, preserving clipping, styled lettering, transparency and gradients.
  function needsPrint(input) {
    const pages=Array.isArray(input)?input:[input];
    return pages.some(page=>{
      const svg=getSVG(page), scene=svg.querySelector('[data-custom-template]');
      if(!scene)return false;
      for(const el of svg.querySelectorAll('[data-custom-template] *')){
        const tag=el.localName;
        if(['radialGradient','pattern','mask','image','use','tspan','marker','filter','style','symbol','svg'].includes(tag))return true;
        if(tag==='linearGradient'&&(el.getAttribute('gradientUnits')==='userSpaceOnUse'||el.hasAttribute('gradientTransform')||el.hasAttribute('href')||el.hasAttribute('spreadMethod')))return true;
        if(tag==='clipPath'&&(el.childElementCount!==1||el.firstElementChild.localName!=='rect'||el.firstElementChild.hasAttribute('transform')||el.getAttribute('clipPathUnits')==='objectBoundingBox'||el.hasAttribute('transform')))return true;
        if(tag==='text'&&(el.hasAttribute('font-style')||el.hasAttribute('font-family')||el.hasAttribute('dy')||el.hasAttribute('dx')))return true;
        if(el.hasAttribute('style')||el.hasAttribute('vector-effect')||el.hasAttribute('display')||el.hasAttribute('visibility')||el.hasAttribute('stroke-opacity')||el.hasAttribute('fill-opacity')||el.hasAttribute('opacity')||el.hasAttribute('stop-opacity')||el.hasAttribute('mask')||el.hasAttribute('filter'))return true;
        if(tag!=='rect'&&/url\(/.test(el.getAttribute('fill')||''))return true;
        if(/url\(/.test(el.getAttribute('stroke')||''))return true;
        for(const attr of el.attributes){
          if(['fill','stroke','stop-color'].includes(attr.name)&&/(rgba|hsla|#[0-9a-f]{4}(?![0-9a-f])|#[0-9a-f]{8}(?![0-9a-f]))/i.test(attr.value))return true;
          if(['x','y','width','height','rx','ry','cx','cy','r','font-size','stroke-width'].includes(attr.name)&&/(%|[a-z]{2,})$/i.test(attr.value))return true;
        }
        // An arc may pack both one-digit flags and a coordinate into one token.
        // The browser handles that form directly.
        if(tag==='path' && /[aA][^a-zA-Z]*[ ,]([01][01])[-.0-9]/.test(el.getAttribute('d')||''))return true;
      }
      return false;
    });
  }

  async function print(input) {
    const svgs=(Array.isArray(input)?input:[input]).map(getSVG);
    const frame=document.createElement('iframe');
    frame.title='PDF 打印预览';
    Object.assign(frame.style,{position:'fixed',left:'-10000px',top:'0',width:'1000px',height:'800px',border:'none'});
    document.body.append(frame);
    const doc=frame.contentDocument,win=frame.contentWindow;
    doc.title=svgs[0].querySelector('title')?.textContent||'eFP';
    const css=['html,body,section{margin:0;padding:0} section{break-after:page} section:last-child{break-after:auto} svg{display:block} *{-webkit-print-color-adjust:exact;print-color-adjust:exact}'];
    svgs.forEach((svg,i)=>{
      const w=pt(svg.getAttribute('width')),h=pt(svg.getAttribute('height')),id='efppage'+i;
      css.push('@page '+id+' { size: '+num(w)+'pt '+num(h)+'pt; margin: 0; }');
      const page=doc.createElement('section');page.style.page=id;page.append(doc.importNode(svg,true));doc.body.append(page);
    });
    const style=doc.createElement('style');style.textContent=css.join('\n');doc.head.append(style);
    win.addEventListener('afterprint',()=>setTimeout(()=>frame.remove(),1000),{once:true});
    await doc.fonts.ready;await new Promise(resolve=>win.requestAnimationFrame(()=>win.requestAnimationFrame(resolve)));
    win.focus();win.print();
  }

  async function encode(input) {
    const pages=Array.isArray(input)?input:[input];
    if(!pages.length)throw Error('PDF 没有可导出的页面。');
    const pdf=new PdfDocument(),catalog=pdf.reserve(),tree=pdf.reserve(),resources=pdf.reserve();
    const fonts=new Fonts(pdf),env={pdf,fonts,formIds:{},formNames:new Map(),shadeIds:{},shadeNames:new Map()};
    const children=[];
    for(const page of pages){
      const {w,h,userUnit,content}=renderPage(getSVG(page),env);
      children.push(pdf.add('<< /Type /Page /Parent '+ref(tree)+' /MediaBox [0 0 '+and(w,h)+']'+(userUnit>1?' /UserUnit '+userUnit:'')+' /Resources '+ref(resources)+' /Contents '+ref(content)+' >>'));
      if(pages.length>1)await new Promise(resolve=>setTimeout(resolve,0));
    }
    fonts.embed();
    pdf.objects[resources]='<< /Font '+dictionary(fonts.all)+' /XObject '+dictionary(env.formIds)+' /Shading '+dictionary(env.shadeIds)+' >>';
    pdf.objects[tree]='<< /Type /Pages /Count '+children.length+' /Kids ['+children.map(ref).join(' ')+'] >>';
    pdf.objects[catalog]='<< /Type /Catalog /Pages '+ref(tree)+' >>';
    return pdf.finish(catalog);
  }
  window.EfpPDF=Object.freeze({encode,needsPrint,print});
})();
