(() => {
  'use strict';
  const paper = {A4:[210,297], A5:[148,210]};
  const automatic = () => ({mode:'auto', width:210, height:297});
  const fixed = board => !!board && board.mode !== 'auto';
  const positive = n => Number.isFinite(n) && n > 0;

  // Grow the viewBox around its centre. The root dimensions always describe the
  // requested sheet, and the original geometry, clipping paths and row positions
  // remain in the coordinate system used by the vector and strip TIFF encoders.
  function fit(svg, board) {
    if (!fixed(board)) return svg;
    if (!positive(board.width) || !positive(board.height)) throw Error('画布宽和高必须为正数。');
    const [x,y,w,h] = svg.getAttribute('viewBox').trim().split(/[\s,]+/).map(Number);
    const unitsPerMM = Math.max(w/parseFloat(svg.getAttribute('width')), w/board.width, h/board.height);
    const sheetW = board.width * unitsPerMM, sheetH = board.height * unitsPerMM;
    const box = [x + (w-sheetW)/2, y + (h-sheetH)/2, sheetW, sheetH];
    svg.setAttribute('viewBox',box.join(' '));
    svg.setAttribute('width',board.width+'mm');
    svg.setAttribute('height',board.height+'mm');
    // All export layouts draw a white rect directly beneath the content.
    const background = Array.from(svg.children).find(node => node.localName === 'rect');
    if (background) ['x','y','width','height'].forEach((key,i) => background.setAttribute(key,box[i]));
    return svg;
  }

  function controls(host,onChange) {
    host.innerHTML = `<label for="paper-preset">图版画布</label><select id="paper-preset">
      <option value="auto">自动 · 随内容</option><option value="A4">A4</option><option value="A5">A5</option><option value="custom">自定义尺寸</option></select>
      <div id="paper-dimensions" hidden><div class="paper-inputs"><label>宽 (mm)<input id="paper-width" type="number" step="any" inputmode="decimal"></label>
      <label>高 (mm)<input id="paper-height" type="number" step="any" inputmode="decimal"></label></div>
      <button type="button" id="paper-swap" class="text-action">交换宽高</button><span id="paper-orientation"></span></div>
      <p id="paper-error" role="status" hidden>请输入大于零的画布宽度和高度。</p>`;
    const preset = host.querySelector('#paper-preset'), width = host.querySelector('#paper-width');
    const height = host.querySelector('#paper-height'), swap = host.querySelector('#paper-swap');
    const dimensions = host.querySelector('#paper-dimensions'), orientation = host.querySelector('#paper-orientation');
    const error = host.querySelector('#paper-error');
    let current = automatic(), locked = false;
    function sync() {
      preset.value = current.mode;
      dimensions.hidden = !fixed(current);
      const valid = !fixed(current) || (positive(current.width) && positive(current.height));
      error.hidden = valid;
      for (const field of [width,height]) field.setAttribute('aria-invalid', String(!field.closest('[hidden]') && !positive(field.valueAsNumber)));
      swap.disabled = !valid || locked;
      orientation.textContent = valid && fixed(current) ? (current.width === current.height ? '正方形' : current.width > current.height ? '横向' : '纵向') : '';
      return valid;
    }
    function show(board) {
      current = {...board};
      width.value = current.width; height.value = current.height;
      sync();
    }
    function changed() {onChange({...current},sync());}
    preset.onchange = () => {
      const mode = preset.value;
      if (Object.prototype.hasOwnProperty.call(paper,mode)) {
        const [short,long] = paper[mode];
        const landscape = current.width > current.height;
        show({mode, width:landscape?long:short, height:landscape?short:long});
      } else {
        const valid = positive(current.width) && positive(current.height);
        show({...(valid ? current : automatic()),mode});
      }
      changed();
    };
    function edit() {
      current = {mode:'custom',width:width.valueAsNumber,height:height.valueAsNumber};
      changed();
    }
    width.oninput = height.oninput = edit;
    swap.onclick = () => {show({...current,width:current.height,height:current.width});changed();};
    show(current);
    return {show, disable(busy) {locked=busy; preset.disabled=width.disabled=height.disabled=busy; sync();}};
  }
  window.EfpCanvas = Object.freeze({automatic,fixed,fit,controls});
})();
