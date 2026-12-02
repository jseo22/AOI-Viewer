import { downloadModel, readHeader, readAnnotations, verifySidecar } from './model.mjs';

const modelUrl = new URL('../assets/shoe_main_colored.ply', import.meta.url);
const jsonUrl = new URL('../assets/shoe_main_colored_aoi.json', import.meta.url);
const status = document.querySelector('#status');
const progress = document.querySelector('progress');
const model = document.querySelector('#model');
const all = document.querySelector('#all');
const reset = document.querySelector('#reset');

async function loadSidecar() {
  const response = await fetch(jsonUrl);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('AOI JSON 요청 실패 (HTTP ' + response.status + ')');
  return response.json();
}

function wireLegend(entries, viewer) {
  let selected = 0;
  let preview = 0;
  const buttons = new Map();
  function update() {
    for (const [id, button] of buttons) button.setAttribute('aria-pressed', String(id === selected));
    viewer.highlight(preview || selected);
  }
  buttons.set(0,all);
  all.onclick = () => { preview = selected = 0; update(); viewer.reset(); };
  const legend = document.querySelector('#legend');
  for (const {id,name,color} of entries) {
    const button = document.createElement('button');
    button.type = 'button';
    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.style.backgroundColor = 'rgb(' + color.map(value => Math.round(value * 255)).join(',') + ')';
    swatch.setAttribute('aria-hidden','true');
    button.append(swatch,name);
    button.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'touch') { preview = id; update(); }
    });
    button.addEventListener('pointerleave', () => { preview = 0; update(); });
    button.onclick = () => { selected = selected === id ? 0 : id; preview = 0; update(); viewer.focus(selected); };
    buttons.set(id,button);
    legend.append(button);
  }
  update();
}

async function start() {
  if (location.protocol === 'file:') throw new Error('HTTP 서버에서 viewer.html을 열어주세요.');
  const {createViewer} = await import('./render.mjs').catch(error => {
    throw new Error('Three.js 렌더링 모듈을 불러오지 못했습니다. CDN 연결을 확인해주세요.', {cause:error});
  });
  const buffer = await downloadModel(modelUrl, (loaded,total) => {
    if (total) progress.value = Math.min(1,loaded / total);
    else progress.removeAttribute('value');
    status.textContent = '모델 다운로드 중 · ' + (loaded/1e6).toFixed(1) + ' MB' +
      (total ? ' / ' + (total/1e6).toFixed(1) + ' MB' : '');
  });
  status.textContent = 'Gaussian 모델을 초기화하고 있습니다.';
  progress.removeAttribute('value');
  const ply = readHeader(buffer);
  const annotations = await readAnnotations(ply,loadSidecar);
  status.textContent='설문 원본 색상을 준비하고 있습니다.';
  const metadata=await fetch(new URL('../assets/survey-original-colors.json',import.meta.url)).then(r=>{if(!r.ok)throw new Error('원본 색상 정보 로드 실패');return r.json();});
  await verifySidecar(ply,metadata);
  const originalColors=await fetch(new URL('../assets/survey-original-colors.rgb',import.meta.url)).then(r=>{if(!r.ok)throw new Error('원본 색상 로드 실패');return r.arrayBuffer();});
  if(originalColors.byteLength!==ply.count*3)throw new Error('원본 색상 개수 불일치');
  const viewer = createViewer(model,ply,annotations,new Uint8Array(originalColors));
  wireLegend(annotations.entries,viewer);
  document.querySelector('#loading').hidden = true;
  all.disabled = reset.disabled = false;
  reset.onclick = viewer.reset;
  model.querySelector('canvas').addEventListener('webglcontextlost', () => {
    document.querySelector('#loading').hidden = false;
    progress.hidden = true;
    status.textContent = 'WebGL 연결이 끊겼습니다. 페이지를 새로고침해주세요.';
    all.disabled = reset.disabled = true;
  });
}

start().catch(error => {
  status.textContent = '모델을 열 수 없습니다. ' + error.message;
  progress.hidden = true;
});

