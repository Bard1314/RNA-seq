(() => {
  'use strict';

  const presets = [
    { name: '蓝白红', colors: ['#0571B0', '#92C5DE', '#F7F7F7', '#F4A582', '#CA0020'] },
    { name: '黄橙红', colors: ['#FFFFB2', '#FECC5C', '#FD8D3C', '#F03B20', '#BD0026'] },
    { name: 'Viridis', colors: ['#440154', '#3B528B', '#21918C', '#5EC962', '#FDE725'] }
  ];
  const anchorLabels = ['低值', '中值', '高值'];
  const gradient = colors => 'linear-gradient(to right, ' + colors.join(', ') + ')';
  const svgNS = 'http://www.w3.org/2000/svg';
  let activeDialog;

  function hexColor(value) {
    let hex = String(value).trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(hex)) hex = [...hex].map(char => char + char).join('');
    return /^[0-9a-f]{6}$/i.test(hex) ? '#' + hex.toUpperCase() : null;
  }

  const bytes = color => [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16));
  const fromBytes = rgb => '#' + rgb.map(byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();

  function parseEntry(value) {
    const entered = String(value ?? '').trim().replaceAll('，', ',');
    const split = entered.match(/^(.+?)(?:\s*[,;；]\s*|\s*)(#[0-9a-f]{3}(?:[0-9a-f]{3})?)$/i);
    if (split) {
      const rgb = parseRGB(split[1]);
      if (rgb) {
        if (rgb === hexColor(split[2])) return { color: rgb };
        return { error: 'RGB 与 HEX 表示的颜色不同。' };
      }
    }
    const color = hexColor(entered) || parseRGB(entered);
    return color ? { color } : { error: entered ? '请输入 HEX，或 0–255 的三个 RGB 整数。' : '请输入颜色。' };
  }

  function parseRGB(value) {
    const css = value.match(/^rgb\s*\((.*)\)$/i);
    const parts = (css ? css[1] : value).trim().match(/^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/);
    if (!parts) return null;
    const numbers = parts.slice(1).map(Number);
    return numbers.every(channel => channel <= 255) ? fromBytes(numbers) : null;
  }

  function expand(anchors) {
    const midpoint = (a,b) => {
      const right = bytes(b);
      return fromBytes(bytes(a).map((start,i) => Math.round((start + right[i]) / 2)));
    };
    const [low,mid,high] = anchors;
    return [low,midpoint(low,mid),mid,midpoint(mid,high),high];
  }

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function lineIcon(path) {
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const line = document.createElementNS(svgNS, 'path');
    line.setAttribute('d', path);
    svg.append(line);
    return svg;
  }

  window.openPaletteEditor = function openPaletteEditor(options = {}) {
    if (activeDialog?.isConnected) return;
    const incoming = Array.isArray(options.palette) ? options.palette.map(color => parseEntry(color).color) : [];
    const initialPalette = incoming.length === 5 && incoming.every(Boolean) ? incoming : [...presets[0].colors];
    let baseline = [...initialPalette];
    let colors = [...baseline];
    const origin = document.activeElement;
    const dialog = make('dialog', 'efp-palette');
    activeDialog = dialog;
    dialog.setAttribute('aria-labelledby', 'efp-palette-title');
    dialog.setAttribute('aria-modal', 'true');
    const close = () => {
      if (typeof dialog.close === 'function' && dialog.open) dialog.close();
      dialog.remove();
      if (activeDialog === dialog) activeDialog = null;
      if (origin?.isConnected) origin.focus({ preventScroll: true });
    };

    const head = make('header', 'efp-palette__head');
    const title = make('h2', '', '编辑配色');
    title.id = 'efp-palette-title';
    const x = make('button', 'efp-palette__icon-action');
    x.type = 'button';
    x.setAttribute('aria-label', '关闭配色编辑器');
    x.append(lineIcon('M6 6l12 12M18 6L6 18'));
    x.addEventListener('click', close);
    head.append(title, x);

    const body = make('div', 'efp-palette__body');
    const presetTitle = make('h3', '', '预设色带');
    const presetsRow = make('div', 'efp-palette__presets');
    const presetButtons = presets.map(preset => {
      const button = make('button', 'efp-palette__preset');
      button.type = 'button';
      const swatch = make('span', 'efp-palette__mini-gradient');
      swatch.style.backgroundImage = gradient(preset.colors);
      swatch.setAttribute('aria-hidden', 'true');
      button.append(swatch, make('span', '', preset.name));
      button.addEventListener('click', () => {
        baseline = [...preset.colors];
        colors = [...baseline];
        sync(true);
      });
      presetsRow.append(button);
      return button;
    });

    const previewHead = make('div', 'efp-palette__row-heading');
    previewHead.append(make('h3', '', '色带预览'));
    const reverse = make('button', 'efp-palette__reverse', '');
    reverse.type = 'button';
    reverse.append(lineIcon('M3 8h16m-4-4 4 4-4 4M21 16H5m4-4-4 4 4 4'), make('span', '', '反转色带'));
    previewHead.append(reverse);
    const ramp = make('div', 'efp-palette__ramp');
    ramp.setAttribute('aria-hidden', 'true');
    const ticks = make('div', 'efp-palette__ticks');
    const scaleLabels = [options.lowLabel, options.centerLabel, options.highLabel];
    anchorLabels.forEach((label, i) => {
      const tick = make('span', '', label + ' · ' + (scaleLabels[i] ?? (50 * i + '%')));
      ticks.append(tick);
    });

    const anchorTitle = make('h3', '', '自定义三个锚点');
    const hint = make('p', 'efp-palette__hint', '点选色块或输入 HEX / RGB，例如 #8B00F7 或 139,0,247。');
    hint.id = 'efp-palette-hint';
    const grid = make('div', 'efp-palette__grid');
    const restore = make('button', 'efp-palette__restore', '还原本次修改');
    restore.type = 'button';
    const cancel = make('button', 'efp-palette__cancel', '取消');
    const apply = make('button', 'efp-palette__apply', '应用配色');
    cancel.type = apply.type = 'button';

    const pickers = anchorLabels.map((label, index) => {
      const item = make('div', 'efp-palette__item');
      const name = make('label', 'efp-palette__anchor-label', label);
      const input = make('input', 'efp-palette__color');
      input.id = 'efp-palette-color-' + index;
      input.type = 'color';
      name.htmlFor = input.id;
      const code = make('input', 'efp-palette__hex');
      code.type = 'text';
      code.spellcheck = false;
      code.autocomplete = 'off';
      code.placeholder = '#8B00F7';
      code.setAttribute('aria-label', label + '颜色，HEX 或 RGB');
      const error = make('span', 'efp-palette__error');
      error.id = 'efp-palette-error-' + index;
      error.setAttribute('aria-live', 'polite');
      code.setAttribute('aria-describedby', hint.id + ' ' + error.id);
      const rgb = make('span', 'efp-palette__rgb');
      input.addEventListener('input', () => {
        code.value = hexColor(input.value);
        edit(index);
      });
      code.addEventListener('input', () => edit(index));
      code.addEventListener('paste', event => {
        // Single-line inputs can strip spreadsheet tabs or line breaks.
        const pasted = event.clipboardData?.getData('text/plain');
        if (!pasted || !/[\t\r\n]/.test(pasted)) return;
        event.preventDefault();
        const value = pasted.trim().replace(/\s+/g, ' ');
        code.setRangeText(value, code.selectionStart, code.selectionEnd, 'end');
        edit(index);
      });
      code.addEventListener('blur', () => {
        const parsed = parseEntry(code.value);
        if (parsed.color) code.value = parsed.color;
        validateFields();
      });
      item.append(name, input, code, rgb, error);
      grid.append(item);
      return { input, code, rgb, error };
    });

    function edit(index) {
      const pick = pickers[index];
      const parsed = parseEntry(pick.code.value);
      if (parsed.color) {
        const anchors = [colors[0], colors[2], colors[4]];
        anchors[index] = parsed.color;
        colors = anchors.every((color, i) => color === baseline[i * 2]) ? [...baseline] : expand(anchors);
        pick.input.value = parsed.color;
      }
      sync(false);
    }

    function validateFields() {
      let valid = true;
      for (const { code, error } of pickers) {
        const parsed = parseEntry(code.value);
        code.setAttribute('aria-invalid', String(!parsed.color));
        error.textContent = parsed.error || '';
        if (!parsed.color) valid = false;
      }
      apply.disabled = !valid;
      reverse.disabled = !valid;
      restore.disabled = valid && colors.every((color,i) => color === initialPalette[i]);
      return valid;
    }

    function sync(writeFields) {
      pickers.forEach((picker,i) => {
        const color = colors[i * 2];
        if (writeFields) {
          picker.input.value = color;
          picker.code.value = color;
        }
        picker.rgb.textContent = 'RGB ' + bytes(color).join(', ');
      });
      validateFields();
      ramp.style.backgroundImage = gradient(colors);
      presets.forEach((preset, i) => {
        const selected = preset.colors.every((color, j) => colors[j] === color);
        presetButtons[i].setAttribute('aria-pressed', String(selected));
      });
    }

    reverse.addEventListener('click', () => {
      baseline = [...baseline].reverse();
      colors = [...colors].reverse();
      sync(true);
    });
    restore.addEventListener('click', () => {
      baseline = [...initialPalette];
      colors = [...baseline];
      sync(true);
    });
    cancel.addEventListener('click', close);
    apply.addEventListener('click', () => {
      if (!validateFields()) return;
      const next = [...colors];
      close();
      if (typeof options.onApply === 'function') options.onApply(next);
    });
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close();
    });
    body.append(presetTitle, presetsRow, previewHead, ramp, ticks, anchorTitle, hint, grid);
    const footer = make('footer', 'efp-palette__footer');
    footer.append(restore, cancel, apply);
    dialog.append(head, body, footer);
    document.body.append(dialog);
    sync(true);
    dialog.showModal();
    x.focus({ preventScroll: true });
  };
})();
