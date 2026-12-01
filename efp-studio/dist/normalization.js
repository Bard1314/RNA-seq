(() => {
  'use strict';

  const modes = new Map([
    ['all', ['none', 'all', '全矩阵共用色标']],
    ['gene', ['none', 'gene', '当前基因独立色标']],
    ['minmax-global', ['minmax', 'all', '全矩阵 Min–max']],
    ['minmax-gene', ['minmax', 'gene', '逐基因 Min–max']],
    ['minmax-sample', ['minmax', 'sample', '逐样本 Min–max']],
    ['zscore-global', ['zscore', 'all', '全矩阵 Z-score']],
    ['zscore-gene', ['zscore', 'gene', '逐基因 Z-score']],
    ['zscore-sample', ['zscore', 'sample', '逐样本 Z-score']]
  ]);
  const matrices = new WeakMap();

  function newStats() {
    return {min: Infinity, max: -Infinity, count: 0, mean: 0, m2: 0, sd: 0};
  }

  function updateBounds(stats, value) {
    if (value < stats.min) stats.min = value;
    if (value > stats.max) stats.max = value;
  }

  function minmax(stats, value) {
    if (stats.max === stats.min) return 0;
    return (value - stats.min) / (stats.max - stats.min);
  }

  // Welford on the group's [0,1] coordinates keeps both tiny and huge input
  // magnitudes from under/overflowing the second moment. Z is affine-invariant.
  function updateMoments(stats, value) {
    const scaled = minmax(stats, value);
    const delta = scaled - stats.mean;
    stats.count++;
    stats.mean += delta / stats.count;
    stats.m2 += delta * (scaled - stats.mean);
  }

  function finishStats(stats) {
    stats.sd = stats.count ? Math.sqrt(Math.max(0, stats.m2 / stats.count)) : 0;
  }

  function zscore(stats, value) {
    return stats.sd > 0 ? (minmax(stats, value) - stats.mean) / stats.sd : 0;
  }

  function zExtent(stats) {
    // Z increases monotonically with the input, so only two endpoints matter.
    return stats.sd > 0 ? Math.max(stats.mean, 1 - stats.mean) / stats.sd : 0;
  }

  function collect(matrix, log) {
    const rows = new Map();
    const global = newStats();
    const samples = Array.from(matrix.samples, newStats);
    const names = matrix.geneOrder || Object.keys(matrix.genes);
    for (const gene of names) {
      const source = matrix.genes[gene];
      const values = source.every(v => v === null || Number.isFinite(v)) ? source :
        Array.from(source, v => Number.isFinite(v) ? v : null);
      const inputValues = log ? Array.from(values, v => v === null ? null : Math.log1p(v) / Math.LN2) : values;
      const stats = newStats();
      rows.set(gene, {values, inputValues, stats});
      for (let i = 0; i < inputValues.length; i++) {
        const x = inputValues[i];
        if (x === null) continue;
        updateBounds(stats, x);
        updateBounds(samples[i], x);
        updateBounds(global, x);
      }
    }

    let geneExtent = 0;
    for (const {inputValues, stats} of rows.values()) {
      for (let i = 0; i < inputValues.length; i++) {
        const x = inputValues[i];
        if (x === null) continue;
        updateMoments(stats, x);
        updateMoments(samples[i], x);
        updateMoments(global, x);
      }
      finishStats(stats);
      geneExtent = Math.max(geneExtent, zExtent(stats));
    }
    let sampleExtent = 0;
    for (const stats of samples) {
      finishStats(stats);
      sampleExtent = Math.max(sampleExtent, zExtent(stats));
    }
    finishStats(global);
    return {rows, samples, global, extents: {all: zExtent(global), gene: geneExtent, sample: sampleExtent}};
  }

  function fraction(value, min, max) {
    if (!Number.isFinite(value)) return null;
    return max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) : 0;
  }

  function createEngine(data, mode, transform, unit) {
    const [method, scope, scopeLabel] = modes.get(mode);
    const log = transform === 'log';
    const inputLabel = log ? `log₂(${unit} + 1)` : unit;
    const scaleLabel = method === 'none' ? inputLabel : method === 'minmax' ? 'Min–max' : 'Z-score';
    const sharedScale = mode !== 'gene';
    const extent = data.extents[scope] || 1;
    const common = {mode, method, scope, transform, log, inputLabel, scaleLabel, scopeLabel, sharedScale};
    const recent = new Map();

    function forGene(gene) {
      if (recent.has(gene)) return recent.get(gene);
      const row = data.rows.get(gene);
      if (!row) throw new RangeError('矩阵中未找到基因「' + gene + '」。');
      const {values, inputValues, stats} = row;
      const basis = scope === 'gene' ? stats : data.global;
      let transformed = inputValues;
      let min = 0;
      let max = basis.count ? basis.max : 0;
      if (method !== 'none') {
        const map = method === 'minmax' ? minmax : zscore;
        transformed = Array.from(inputValues, (x, i) => x === null ? null :
          map(scope === 'sample' ? data.samples[i] : basis, x));
        min = method === 'zscore' ? -extent : 0;
        max = method === 'zscore' ? extent : 1;
      }
      const config = {...common, values, inputValues, transformed, min, max, domain: [min, max]};
      // Keep common interactive requests allocation-free without accumulating a
      // second matrix of row configs during large batch exports.
      if (recent.size >= 128) recent.delete(recent.keys().next().value);
      recent.set(gene, config);
      return config;
    }
    return {forGene};
  }

  function prepare(matrix, transform = 'log', mode = 'all') {
    if (transform !== 'raw' && transform !== 'log') throw new RangeError('未知的数值转换。');
    if (!modes.has(mode)) throw new RangeError('未知的归一化方法。');
    let transforms = matrices.get(matrix);
    if (!transforms) {
      transforms = new Map();
      matrices.set(matrix, transforms);
    }
    let data = transforms.get(transform);
    if (!data) {
      data = collect(matrix, transform === 'log');
      transforms.set(transform, data);
    }
    if (mode !== data.activeMode) {
      data.engine = createEngine(data, mode, transform, matrix.unit || 'FPKM');
      data.activeMode = mode;
    }
    return data.engine;
  }

  window.EFPNormalization = Object.freeze({prepare, fraction});
})();
