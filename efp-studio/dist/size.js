(() => {
  'use strict';
  const min=25,max=300,step=10;
  function validate(value){
    return Number.isFinite(value)?Math.min(max,Math.max(min,Math.round(value))):100;
  }
  function control(host,label,onChange){
    host.classList.add('size-control');host.setAttribute('role','group');host.setAttribute('aria-label',label);
    host.innerHTML=`<button type="button" data-step="down" aria-label="缩小${label}">−</button><label><input type="number" min="${min}" max="${max}" step="1" inputmode="numeric" aria-label="${label}百分比"><span>%</span></label><button type="button" data-step="up" aria-label="增大${label}">+</button><button type="button" data-step="reset" class="size-reset" aria-label="重置${label}">重置</button>`;
    const input=host.querySelector('input'),[down,up,reset]=host.querySelectorAll('button');
    let value=100,locked=false;
    function set(next){value=validate(next);input.value=value;input.disabled=locked;down.disabled=locked||value<=min;up.disabled=locked||value>=max;reset.disabled=locked||value===100;}
    function change(next){const previous=value;set(next);if(value!==previous)onChange(value);}
    const commit=()=>change(Number.isFinite(input.valueAsNumber)?input.valueAsNumber:value);
    input.onchange=commit;input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();commit();input.blur();}};
    down.onclick=()=>change(value-step);up.onclick=()=>change(value+step);reset.onclick=()=>change(100);
    set(value);return {set,disable(flag){locked=flag;set(value);}};
  }
  window.EfpSize=Object.freeze({control,validate});
})();
