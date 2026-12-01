(() => {
  'use strict';
  const dpi = 300;
  const maxOffset = 0xffffffff;
  const inches = {mm:1/25.4, cm:1/2.54, in:1, pt:1/72, pc:1/6, px:1/96};

  function pixels(length) {
    const match = /^\s*(\d*\.?\d+(?:e[+-]?\d+)?)\s*(mm|cm|in|pt|pc|px)?\s*$/i.exec(length);
    const value = match && Math.round(Number(match[1]) * inches[(match[2] || 'px').toLowerCase()] * dpi);
    if (!value || value < 1 || value > maxOffset) throw new Error('无法读取图版的打印尺寸，请改用 SVG 导出。');
    return value;
  }

  function svgRoot(svg) {
    if (typeof svg === 'string') svg = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
    if (svg?.localName !== 'svg') throw new Error('TIFF 导出需要完整的 SVG 图版。');
    return svg;
  }

  // Serialize each publication row once. Clipping the SVG viewport and omitting distant
  // rows keeps raster buffers small even when the entire plate is taller than a canvas.
  function prepareBands(svg, width, height) {
    const serialize = new XMLSerializer();
    const frame = svg.cloneNode(false);
    frame.setAttribute('width', width);
    frame.setAttribute('height', height);
    const open = serialize.serializeToString(frame).replace(/\/>$/, '>').replace(/<\/(?:[\w.-]+:)?svg>$/, '');
    const base = svg.viewBox.baseVal;
    const sections = [];
    let rowSection;
    for (const node of svg.children) {
      if (['title','desc','metadata'].includes(node.localName)) continue;
      const markup = serialize.serializeToString(node);
      const top = Number(node.getAttribute('data-y'));
      const span = Number(node.getAttribute('data-height'));
      if (node.hasAttribute('data-plate-row') && Number.isFinite(top) && span > 0) {
        if (!rowSection) {
          rowSection = [];
          sections.push(rowSection);
        }
        rowSection.push({top, bottom:top + span, markup});
      } else {
        rowSection = null;
        sections.push(markup);
      }
    }
    // Account for subpixel rounding at the declared print size. On a very tall plate,
    // even a fractional pixel of horizontal letterboxing can shift rows significantly.
    const hasBox = base.width > 0 && base.height > 0;
    const aspect = svg.preserveAspectRatio.baseVal;
    const scaleX = width / base.width, scaleY = height / base.height;
    const scale = aspect.align === 1 ? scaleY :
      (aspect.meetOrSlice === 2 ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY));
    const yAlign = aspect.align <= 4 ? 0 : aspect.align <= 7 ? 0.5 : 1;
    const yOffset = (height - base.height * scale) * yAlign;
    return (y, rows) => {
      const parts = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${rows}" viewBox="0 ${y} ${width} ${rows}">`, open];
      const extra = 4 / scale;
      const min = hasBox ? base.y + (y - yOffset) / scale - extra : -Infinity;
      const max = hasBox ? base.y + (y + rows - yOffset) / scale + extra : Infinity;
      for (const section of sections) {
        if (typeof section === 'string') { parts.push(section); continue; }
        // Row extents from the plate layout are ordered from top to bottom.
        let low = 0, high = section.length;
        while (low < high) {
          const middle = low + Math.floor((high - low) / 2);
          if (section[middle].bottom < min) low = middle + 1;
          else high = middle;
        }
        for (let i = low; i < section.length && section[i].top <= max; i++) parts.push(section[i].markup);
      }
      parts.push(`</${svg.tagName}></svg>`);
      return new Blob(parts, {type:'image/svg+xml;charset=utf-8'});
    };
  }

  async function paint(ctx, blob) {
    const url = URL.createObjectURL(blob);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.drawImage(image, 0, 0);
    } finally { URL.revokeObjectURL(url); }
  }

  function rgbStrip(ctx, width, y, rows) {
    const rgba = ctx.getImageData(0, y, width, rows).data;
    const rgb = new Uint8Array(width * rows * 3);
    for (let r = 0, w = 0; w < rgb.length; r += 4, w += 3) {
      rgb[w] = rgba[r]; rgb[w+1] = rgba[r+1]; rgb[w+2] = rgba[r+2];
    }
    return rgb;
  }

  function directory(width, height, rowsPerStrip, strips, compression) {
    // Classic little-endian TIFF. StripOffsets and StripByteCounts must be inlined
    // when a tiny figure fits in a single strip. Offsets refer to the final Blob.
    const count = 13;
    const ifdEnd = 8 + 2 + count * 12 + 4;
    const bits = ifdEnd, resolution = bits + 6;
    const offsets = resolution + 8, lengths = offsets + 4 * strips.length;
    const dataStart = strips.length === 1 ? offsets : lengths + 4 * strips.length;
    const head = new Uint8Array(dataStart);
    const out = new DataView(head.buffer);
    out.setUint16(0, 0x4949, true);
    out.setUint16(2, 42, true);
    out.setUint32(4, 8, true);
    out.setUint16(8, count, true);
    let pos = 10;
    function tag(id, type, n, value) {
      out.setUint16(pos, id, true); out.setUint16(pos + 2, type, true); out.setUint32(pos + 4, n, true);
      if (type === 3 && n === 1) out.setUint16(pos + 8, value, true);
      else out.setUint32(pos + 8, value, true);
      pos += 12;
    }
    tag(256,4,1,width); tag(257,4,1,height); tag(258,3,3,bits); tag(259,3,1,compression);
    tag(262,3,1,2); // RGB
    tag(273,4,strips.length,strips.length === 1 ? dataStart : offsets);
    tag(277,3,1,3); tag(278,4,1,rowsPerStrip);
    tag(279,4,strips.length,strips.length === 1 ? strips[0].size : lengths);
    tag(282,5,1,resolution); tag(283,5,1,resolution); tag(284,3,1,1); // chunky RGB
    tag(296,3,1,2); // inches
    for (let i = 0; i < 3; i++) out.setUint16(bits + 2 * i, 8, true);
    out.setUint32(resolution, dpi, true); out.setUint32(resolution + 4, 1, true);
    let at = dataStart;
    strips.forEach((strip, i) => {
      if (strips.length > 1) {
        out.setUint32(offsets + 4 * i, at, true);
        out.setUint32(lengths + 4 * i, strip.size, true);
      }
      at += strip.size;
      if (at > maxOffset) throw new Error('文件超过单张标准 TIFF 的 4 GB 上限，请改为导出 SVG 或 PDF。');
    });
    return head;
  }

  async function encode(input, {onProgress, signal} = {}) {
    const svg = svgRoot(input);
    const width = pixels(svg.getAttribute('width'));
    const height = pixels(svg.getAttribute('height'));
    if (width > 16384) throw new Error('当前图版太宽，请减少每行的列数，或导出矢量 PDF / SVG。');
    const makeBand = prepareBands(svg, width, height);
    const rowsPerStrip = Math.max(1, Math.min(256, Math.floor(512 * 1024 / (3 * width))));
    const bandBudget = Math.min(4096, Math.floor(4 * 1024 * 1024 / width));
    const rowsPerBand = Math.max(1, Math.floor(bandBudget / rowsPerStrip)) * rowsPerStrip;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    const ctx = canvas.getContext('2d', {alpha:false,willReadFrequently:true});
    if (!ctx) throw new Error('浏览器无法创建绘图画布，请改用 SVG 或 PDF 导出。');
    let compression = 1;
    try { new CompressionStream('deflate'); compression = 8; } catch { /* Uncompressed baseline TIFF is valid everywhere. */ }
    const strips = [];
    try {
      for (let y = 0; y < height; y += rowsPerBand) {
        signal?.throwIfAborted();
        const rows = Math.min(rowsPerBand, height - y);
        canvas.height = rows;
        await paint(ctx, makeBand(y, rows));
        for (let line = 0; line < rows; line += rowsPerStrip) {
          signal?.throwIfAborted();
          const raw = new Blob([rgbStrip(ctx, width, line, Math.min(rowsPerStrip, rows - line))]);
          const compressed = compression === 8 ? await new Response(raw.stream().pipeThrough(new CompressionStream('deflate'))).blob() : raw;
          strips.push(compressed);
        }
        onProgress?.((y + rows) / height);
        if (y + rows < height) await new Promise(done => setTimeout(done, 0));
      }
      return new Blob([directory(width, height, rowsPerStrip, strips, compression), ...strips], {type:'image/tiff'});
    } finally { canvas.width = canvas.height = 1; }
  }
  window.EfpTIFF = Object.freeze({encode});
})();
