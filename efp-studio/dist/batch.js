(() => {
  'use strict';

  const utf8 = new TextEncoder();
  const utf8Flag = 0x0800;
  const max32 = 0xffffffff;
  const year1980Day1 = 33;
  const crcTable = Uint32Array.from({length:256}, (_, byte) => {
    let value = byte;
    for (let bit=0; bit<8; bit++) {
      value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
    }
    return value >>> 0;
  });

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i=0; i<bytes.length; i++) {
      crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 255];
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function record(signature, size) {
    const data = new DataView(new ArrayBuffer(size));
    data.setUint32(0, signature, true);
    return data;
  }

  function writeHeader(view, start, item) {
    view.setUint16(start, 20, true);
    view.setUint16(start+2, utf8Flag, true);
    view.setUint16(start+4, item.method, true);
    view.setUint16(start+8, year1980Day1, true);
    view.setUint32(start+10, item.crc, true);
    view.setUint32(start+14, item.payload.length, true);
    view.setUint32(start+18, item.rawSize, true);
    view.setUint16(start+22, item.name.length, true);
  }

  function localHeader(item) {
    const v = record(0x04034b50, 30+item.name.length);
    writeHeader(v,4,item);
    new Uint8Array(v.buffer).set(item.name,30);
    return v.buffer;
  }

  function directoryEntry(item, offset) {
    const wideOffset = offset >= max32;
    const extraBytes = wideOffset ? 12 : 0;
    const v = record(0x02014b50, 46+item.name.length+extraBytes);
    v.setUint16(4,20,true);
    writeHeader(v,6,item);
    v.setUint32(42,Math.min(offset,max32),true);
    new Uint8Array(v.buffer).set(item.name,46);
    if (wideOffset) {
      const extraStart = 46 + item.name.length;
      v.setUint16(6,45,true);
      v.setUint16(30,extraBytes,true);
      v.setUint16(extraStart,1,true);
      v.setUint16(extraStart+2,8,true);
      v.setBigUint64(extraStart+4,BigInt(offset),true);
    }
    return v.buffer;
  }

  function finishDirectory(count, directorySize, offset) {
    // ZIP64 is required for very large expression matrices (including >65535 genes).
    const zip64 = count >= 0xffff || directorySize >= max32 || offset >= max32;
    const end = record(0x06054b50,22);
    end.setUint16(8, Math.min(count,0xffff), true);
    end.setUint16(10, Math.min(count,0xffff), true);
    end.setUint32(12, Math.min(directorySize,max32), true);
    end.setUint32(16, Math.min(offset,max32), true);
    if (!zip64) return [end.buffer];
    const ext = record(0x06064b50,56);
    ext.setBigUint64(4,44n,true);
    ext.setUint16(12,45,true);
    ext.setUint16(14,45,true);
    ext.setBigUint64(24,BigInt(count),true);
    ext.setBigUint64(32,BigInt(count),true);
    ext.setBigUint64(40,BigInt(directorySize),true);
    ext.setBigUint64(48,BigInt(offset),true);
    const locator = record(0x07064b50,20);
    locator.setBigUint64(8,BigInt(offset+directorySize),true);
    locator.setUint32(16,1,true);
    return [ext.buffer, locator.buffer, end.buffer];
  }

  function supportsRawDeflate() {
    try {
      if (typeof CompressionStream !== 'function') return false;
      new CompressionStream('deflate-raw');
      return true;
    } catch {
      return false;
    }
  }

  function checkAbort(signal) {
    if (signal?.aborted) throw new DOMException('已取消导出。', 'AbortError');
  }

  async function makeEntry(config, name, compress) {
    const raw = utf8.encode(window.PistilExport.serialize(config));
    const item = {name:utf8.encode(name), crc:crc32(raw), rawSize:raw.byteLength, payload:raw, method:0};
    if (compress) {
      const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
      if (compressed.byteLength < raw.byteLength) {
        item.payload = compressed;
        item.method = 8;
      }
    }
    return item;
  }

  function uniqueName(base, seen, counters) {
    let candidate = base;
    const key = name => name.normalize('NFKC').toUpperCase();
    const baseKey = key(base);
    let n = counters.get(baseKey) || 1;
    while (seen.has(key(candidate))) {
      n++;
      candidate = base.slice(0,-4) + '~' + n + '.svg';
    }
    counters.set(baseKey,n);
    seen.add(key(candidate));
    return candidate;
  }

  async function exportAllGenes({names, configForGene, onProgress, signal}) {
    checkAbort(signal);
    const order = Array.from(names);
    if (!order.length) throw new Error('当前矩阵没有可导出的基因。');

    // Freeze names, values, fill colours, physical scale, file attribution and geometry
    // before the first await so that changing the UI cannot alter this archive.
    const shapeCopies = new Map();
    const seen = new Set();
    const counters = new Map();
    const snapshots = order.map(name => {
      const snap = window.PistilExport.snapshot(configForGene(name));
      if (!shapeCopies.has(snap.shapes)) {
        shapeCopies.set(snap.shapes, snap.shapes.map(s => ({...s})));
      }
      snap.shapes = shapeCopies.get(snap.shapes);
      return {config:snap, name:uniqueName(window.PistilExport.filename(snap),seen,counters)};
    });
    const first = snapshots[0].config;
    const source = first.matrixName.replace(/\.[a-z0-9]{1,8}$/i,'') || 'rice_pistil';
    const filename = window.PistilExport.portableStem(source) + '_' + order.length + '_SVG.zip';
    const compression = supportsRawDeflate();
    const local = [];
    const directory = [];
    let offset = 0;
    let directorySize = 0;
    let lastYield = performance.now();
    onProgress?.(0, order.length);
    const groupSize = compression ? 8 : 4;

    for (let i=0; i<snapshots.length; i+=groupSize) {
      checkAbort(signal);
      const next = snapshots.slice(i, i+groupSize);
      const entries = await Promise.all(next.map(({config,name}) => makeEntry(config,name,compression)));
      checkAbort(signal);
      for (const entry of entries) {
        const header = localHeader(entry);
        const listed = directoryEntry(entry,offset);
        local.push(header, entry.payload);
        directory.push(listed);
        directorySize += listed.byteLength;
        offset += header.byteLength + entry.payload.byteLength;
      }
      onProgress?.(i + entries.length, order.length);
      if (performance.now() - lastYield >= 32 || i === 0) {
        await new Promise(resolve => setTimeout(resolve,0));
        lastYield = performance.now();
      }
    }
    checkAbort(signal);
    const ending = finishDirectory(order.length, directorySize, offset);
    return {blob:new Blob([...local,...directory,...ending], {type:'application/zip'}), filename};
  }

  window.exportAllGenes = exportAllGenes;
})();
