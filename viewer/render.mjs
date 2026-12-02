import * as THREE from 'three';
import { buildFocusTargets } from './focus.mjs';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// Covariance projection and depth-sorted instanced quads adapted from index.html.
    const splatVertexShader=`
      precision highp float;
      uniform sampler2D splats;
      uniform float texWidth;
      uniform vec2 viewport;
      attribute float gaussianIndex;
      varying vec2 gaussianUV;
      varying vec4 splatColor;
      varying float aoiId;
      vec4 loadPixel(float address){return texture2D(splats,(vec2(mod(address,texWidth),floor(address/texWidth))+0.5)/vec2(texWidth,ceil(float(SPLAT_COUNT)*4.0/texWidth)));}
      void main(){
        float base=gaussianIndex*4.0;
        vec4 centerOpacity=loadPixel(base), c0=loadPixel(base+1.0),c1=loadPixel(base+2.0),color=loadPixel(base+3.0);
        vec4 viewCenter=modelViewMatrix*vec4(centerOpacity.xyz,1.0);
        vec4 clipCenter=projectionMatrix*viewCenter;
        gaussianUV=position.xy*3.0;splatColor=vec4(color.rgb,centerOpacity.w);aoiId=color.a;
        if(viewCenter.z>=-0.0001 || clipCenter.z < -clipCenter.w || clipCenter.z>clipCenter.w){gl_Position=vec4(2.0,2.0,2.0,1.0);return;}
        mat3 cov=mat3(c0.x,c0.y,c0.z,c0.y,c0.w,c1.x,c0.z,c1.x,c1.y);
        mat3 r=mat3(modelViewMatrix);mat3 viewCov=r*cov*transpose(r);
        float z=viewCenter.z;
        float fx=projectionMatrix[0][0]*viewport.x*.5,fy=projectionMatrix[1][1]*viewport.y*.5;
        vec3 jx=vec3(-fx/z,0.0,fx*viewCenter.x/(z*z));
        vec3 jy=vec3(0.0,-fy/z,fy*viewCenter.y/(z*z));
        float a=dot(jx,viewCov*jx)+0.3,b=dot(jx,viewCov*jy),d=dot(jy,viewCov*jy)+0.3;
        float mid=(a+d)*.5,delta=sqrt(max(0.0,(a-d)*(a-d)*.25+b*b));
        float l1=max(mid+delta,0.01),l2=max(mid-delta,0.01);
        vec2 e1=abs(b)>0.00001?normalize(vec2(b,l1-a)):(a>=d?vec2(1.0,0.0):vec2(0.0,1.0));
        vec2 e2=vec2(-e1.y,e1.x);
        vec2 offset=gaussianUV.x*sqrt(l1)*e1+gaussianUV.y*sqrt(l2)*e2;
        gl_Position=clipCenter;gl_Position.xy+=offset*2.0/viewport*clipCenter.w;
      }`;
const splatFragmentShader = `
  precision highp float;
  uniform float activeId;
  varying vec2 gaussianUV;
  varying vec4 splatColor;
  varying float aoiId;
  void main() {
    float r2 = dot(gaussianUV, gaussianUV);
    if (r2 > 9.0) discard;
    float alpha = min(0.99, splatColor.a * exp(-0.5*r2));
    if (activeId > 0.0 && activeId != aoiId) alpha *= 0.15;
    if (alpha < 0.00392) discard;
    gl_FragColor = vec4(splatColor.rgb, alpha);
  }`;

export function createViewer(host, ply, {entries, labels}) {
  const {count, stride, fields, view} = ply;
  const renderer = new THREE.WebGLRenderer({antialias:false});
  if (!renderer.capabilities.isWebGL2) throw new Error('WebGL2 지원 브라우저가 필요합니다.');
  const width = 1024;
  const height = Math.ceil(count * 4 / width);
  if (Math.max(width,height) > renderer.capabilities.maxTextureSize) throw new Error('모델이 GPU 텍스처 크기 한도를 초과합니다.');
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x151e2c);
  const camera = new THREE.PerspectiveCamera(55, 1, .01, 1000);
  camera.up.set(0,-1,0);
  const data = new Float32Array(width * height * 4);
  const keys = ['x','y','z','opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3','f_dc_0','f_dc_1','f_dc_2'];
  const offsets = keys.map(key => fields.get(key).offset);
  const q = new THREE.Quaternion();
  const matrix = new THREE.Matrix4();
  const point = new THREE.Vector3();
  const bounds = new THREE.Box3();
  for (let i = 0; i < count; i++) {
    const read = field => view.getFloat32(i * stride + offsets[field], true);
    const k = i * 16;
    point.set(read(0),read(1),read(2));
    bounds.expandByPoint(point);
    data.set([point.x,point.y,point.z,1/(1+Math.exp(-read(3)))], k);
    q.set(read(8),read(9),read(10),read(7)).normalize();
    const e = matrix.makeRotationFromQuaternion(q).elements;
    const sx = Math.exp(2*read(4)), sy = Math.exp(2*read(5)), sz = Math.exp(2*read(6));
    const cov = (a,b) => e[a]*e[b]*sx + e[a+4]*e[b+4]*sy + e[a+8]*e[b+8]*sz;
    data.set([cov(0,0),cov(0,1),cov(0,2),cov(1,1),cov(1,2),cov(2,2)],k+4);
    if (!Number.isFinite(point.x+point.y+point.z+data[k+3]+data[k+4]+data[k+7]+data[k+9])) {
      throw new Error('유효하지 않은 Gaussian 형상입니다.');
    }
    const id = labels[i];
    for (let c = 0; c < 3; c++) data[k+12+c] = id ? entries[id-1].color[c] :
      Math.max(0,Math.min(1,0.5+0.28209479177387814*read(11+c)));
    data[k+15] = id;
  }
  const texture = new THREE.DataTexture(data,width,height,THREE.RGBAFormat,THREE.FloatType);
  texture.needsUpdate = true;
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3));
  geometry.setIndex([0,1,2,0,2,3]);
  const ids = Float32Array.from({length:count},(_,i)=>i);
  const depth = new Float32Array(count);
  const order = new THREE.InstancedBufferAttribute(ids,1).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('gaussianIndex',order);
  geometry.instanceCount = count;
  const uniforms = {splats:{value:texture},texWidth:{value:width},viewport:{value:new THREE.Vector2()},activeId:{value:0}};
  const material = new THREE.ShaderMaterial({
    defines:{SPLAT_COUNT:count}, uniforms, vertexShader:splatVertexShader, fragmentShader:splatFragmentShader,
    transparent:true, depthTest:true, depthWrite:false, side:THREE.DoubleSide, toneMapped:false
  });
  const mesh = new THREE.Mesh(geometry,material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  host.prepend(renderer.domElement);
  const controls = new OrbitControls(camera,renderer.domElement);
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3()).length() || 1;
  camera.near = size / 10000;
  camera.far = size * 100;
  controls.minDistance = size / 100;
  controls.maxDistance = size * 20;

  const samples=[];
  const sampleStep=Math.max(1,Math.ceil(count/12000));
  for(let i=0;i<count;i+=sampleStep)samples.push({xyz:Array.from(data.slice(i*16,i*16+3)),id:labels[i],opacity:data[i*16+3]});
  let focusTargets;
  let transition=null;
  const reduceMotion=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  function focus(id) {
    if(!focusTargets)focusTargets=buildFocusTargets(samples,center.toArray(),size);
    const view=focusTargets.get(id);if(!view)return;
    const target=new THREE.Vector3(...view.target);
    const vertical=THREE.MathUtils.degToRad(camera.fov)/2;
    const halfFov=Math.min(vertical,Math.atan(Math.tan(vertical)*camera.aspect));
    const distance=Math.max(size*.45,view.radius*1.25/Math.sin(halfFov));
    const position=target.clone().addScaledVector(new THREE.Vector3(...view.direction),Math.min(distance,controls.maxDistance));
    if(reduceMotion){transition=null;controls.target.copy(target);camera.position.copy(position);controls.update();}
    else transition={start:performance.now(),position:camera.position.clone(),target:controls.target.clone(),endPosition:position,endTarget:target};
    draw();
  }
  controls.addEventListener('start',()=>{transition=null;});
  let frame = 0;
  let orderDirty = true;
  let lastSort = -Infinity;
  let sortTimer;
  function render(now) {
    frame = 0;
    if(transition){
      const t=Math.min(1,Math.max(0,(now-transition.start)/650)),ease=t*t*(3-2*t);
      camera.position.lerpVectors(transition.position,transition.endPosition,ease);
      controls.target.lerpVectors(transition.target,transition.endTarget,ease);
      controls.update();orderDirty=true;
      if(t===1)transition=null;
    }
    if (orderDirty && now - lastSort >= 100) {
      camera.updateMatrixWorld();
      const m = camera.matrixWorldInverse.elements;
      for (let i = 0; i < count; i++) depth[i] = m[2]*data[i*16] + m[6]*data[i*16+1] + m[10]*data[i*16+2];
      ids.sort((a,b) => depth[a]-depth[b]);
      order.needsUpdate = true;
      lastSort = now;
      orderDirty = false;
    }
    if (orderDirty && !sortTimer) sortTimer = setTimeout(() => {sortTimer = null; draw();}, 100);
    renderer.render(scene,camera);
    if(transition)draw();
  }
  function draw() { if (!frame) frame = requestAnimationFrame(render); }
  controls.addEventListener('change', () => { orderDirty = true; draw(); });
  controls.addEventListener('end', () => { lastSort = -Infinity; orderDirty = true; draw(); });
  function resize() {
    const width = Math.max(1,host.clientWidth), height = Math.max(1,host.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width,height,false);
    uniforms.viewport.value.set(width,height);
    draw();
  }
  function reset() {
    transition=null;
    const distance = size * Math.max(1.1, 1.15/camera.aspect);
    controls.target.copy(center);
    camera.position.set(center.x-distance,center.y-distance*.16,center.z);
    controls.update();
    lastSort = -Infinity;
    orderDirty = true;
    draw();
  }
  new ResizeObserver(resize).observe(host);
  resize();
  reset();
  return {reset, focus, highlight(id) { uniforms.activeId.value = id; draw(); }};
}

