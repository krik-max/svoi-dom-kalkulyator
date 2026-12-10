import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {RGBELoader} from 'three/addons/loaders/RGBELoader.js';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {SMAAPass} from 'three/addons/postprocessing/SMAAPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const state={area:145,floors:1,roof:'gable',facade:'graphite',terrace:false,garage:false};

const canvas=document.getElementById('house3d');
const stage=document.getElementById('houseBox');
if(!canvas||!stage){console.warn('house3d: нет canvas/houseBox');}

const renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:true});
renderer.setPixelRatio(Math.min(2,devicePixelRatio));
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.32;
renderer.outputColorSpace=THREE.SRGBColorSpace;
const scene=new THREE.Scene();
scene.fog=new THREE.Fog(0x1b2030,46,135);

/* окружение: градиент-фолбэк, поверх — HDRI-закат */
const pmrem=new THREE.PMREMGenerator(renderer);pmrem.compileEquirectangularShader();
function duskGradTex(){
  const c=document.createElement('canvas');c.width=1024;c.height=512;const x=c.getContext('2d');
  const g=x.createLinearGradient(0,0,0,512);
  g.addColorStop(0,'#2a3a5e');g.addColorStop(.46,'#5a6690');g.addColorStop(.55,'#b593a0');
  g.addColorStop(.63,'#edb27f');g.addColorStop(.70,'#ffc98a');g.addColorStop(.78,'#5a4740');g.addColorStop(1,'#20222a');
  x.fillStyle=g;x.fillRect(0,0,1024,512);
  const tex=new THREE.CanvasTexture(c);tex.mapping=THREE.EquirectangularReflectionMapping;tex.colorSpace=THREE.SRGBColorSpace;return tex;
}
function applyEnv(tex,asBg){
  tex.mapping=THREE.EquirectangularReflectionMapping;
  const env=pmrem.fromEquirectangular(tex).texture;
  scene.environment=env;
  if(asBg){scene.background=env;scene.backgroundBlurriness=0.55;scene.backgroundIntensity=0.8;}
  tex.dispose();
}
applyEnv(duskGradTex(),false);
new RGBELoader().setDataType(THREE.HalfFloatType).load(
  'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/venice_sunset_1k.hdr',
  (hdr)=>{applyEnv(hdr,true);tuneLightsForHDRI();},
  undefined,
  ()=>{console.warn('HDRI не загрузился — остаётся градиент');}
);

const camera=new THREE.PerspectiveCamera(34,1.6,0.1,500);
camera.position.set(19,11,21);
const controls=new OrbitControls(camera,canvas);
controls.enableDamping=true;controls.dampingFactor=.07;controls.enablePan=false;
controls.minDistance=14;controls.maxDistance=52;controls.minPolarAngle=.5;controls.maxPolarAngle=1.42;
controls.autoRotate=true;controls.autoRotateSpeed=.5;controls.target.set(0,2.6,0);
controls.addEventListener('start',()=>{controls.autoRotate=false;const h=document.getElementById('rotHint');if(h)h.style.opacity='0';});

/* свет */
const hemi=new THREE.HemisphereLight(0x8293b8,0x241a10,1.05);scene.add(hemi);
const sun=new THREE.DirectionalLight(0xffdcac,3.0);
sun.position.set(-14,15,20);sun.castShadow=true;
sun.shadow.mapSize.set(2048,2048);sun.shadow.camera.near=1;sun.shadow.camera.far=90;
sun.shadow.camera.left=-28;sun.shadow.camera.right=28;sun.shadow.camera.top=28;sun.shadow.camera.bottom=-28;
sun.shadow.bias=-0.0003;sun.shadow.normalBias=0.02;scene.add(sun);
const back=new THREE.DirectionalLight(0x7f93d0,0.7);back.position.set(12,8,-16);scene.add(back);
const fill=new THREE.DirectionalLight(0xffe9d0,0.6);fill.position.set(7,6,22);scene.add(fill);
function tuneLightsForHDRI(){hemi.intensity=0.25;sun.intensity=1.9;back.intensity=0.2;fill.intensity=0.25;}

/* PBR-текстуры (Poly Haven, CORS) */
const texLoader=new THREE.TextureLoader();texLoader.crossOrigin='anonymous';
const TBASE='https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/';
function phTex(slug,map,srgb){const t=texLoader.load(TBASE+slug+'/'+slug+'_'+map+'_1k.jpg');
  t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=srgb?THREE.SRGBColorSpace:THREE.NoColorSpace;t.anisotropy=renderer.capabilities.getMaxAnisotropy();return t;}
function phSet(slug,rx,ry,rot){const s={map:phTex(slug,'diff',true),normalMap:phTex(slug,'nor_gl',false),roughnessMap:phTex(slug,'rough',false)};
  for(const k in s){s[k].repeat.set(rx,ry);if(rot){s[k].center.set(.5,.5);s[k].rotation=rot;}}return s;}
const CLAD_TEX=phSet('weathered_planks',1.6,1.6,Math.PI/2);  // дерево-фасад
const WOOD_TEX=phSet('wood_planks',1,2.2,Math.PI/2);         // дерево-вставка
const PANEL_TEX=phSet('painted_concrete',2.4,2.4,0);         // панель/штукатурка
const BRICK_TEX=phSet('red_brick_03',2.2,2.2,0);             // кирпич
const CONC_TEX=phSet('painted_concrete',3,1.2,0);            // бетон-цоколь
const GRASS_TEX=phSet('aerial_grass_rock',46,46,0);

/* материалы */
function claddingMat(key){
  if(key==='wood'){
    const m=new THREE.MeshStandardMaterial({color:0xb98a58,roughness:.82,metalness:.02,
      map:CLAD_TEX.map,normalMap:CLAD_TEX.normalMap,roughnessMap:CLAD_TEX.roughnessMap,normalScale:new THREE.Vector2(.5,.5)});
    m.envMapIntensity=.9;return m;
  }
  if(key==='brick'){
    const m=new THREE.MeshStandardMaterial({color:0xb98b7a,roughness:.95,metalness:0,
      map:BRICK_TEX.map,normalMap:BRICK_TEX.normalMap,roughnessMap:BRICK_TEX.roughnessMap,normalScale:new THREE.Vector2(.8,.8)});
    m.envMapIntensity=.5;return m;
  }
  const tint=key==='white'?0xd7d1c4:0x3f434a;
  const m=new THREE.MeshStandardMaterial({color:tint,roughness:.86,metalness:.02,
    map:PANEL_TEX.map,normalMap:PANEL_TEX.normalMap,roughnessMap:PANEL_TEX.roughnessMap,normalScale:new THREE.Vector2(.35,.35)});
  m.envMapIntensity=.7;return m;
}
const matWood=new THREE.MeshStandardMaterial({color:0x8a6e4a,roughness:.82,metalness:0,
  map:WOOD_TEX.map,normalMap:WOOD_TEX.normalMap,roughnessMap:WOOD_TEX.roughnessMap,normalScale:new THREE.Vector2(.6,.6)});matWood.envMapIntensity=.5;
const matRoof=new THREE.MeshStandardMaterial({color:0x17181c,roughness:.5,metalness:.2});matRoof.envMapIntensity=.9;matRoof.flatShading=true;
const matFrame=new THREE.MeshStandardMaterial({color:0x15161b,roughness:.45,metalness:.35});matFrame.envMapIntensity=.9;
const matBase=new THREE.MeshStandardMaterial({color:0x8f8c86,roughness:1,metalness:0,
  map:CONC_TEX.map,normalMap:CONC_TEX.normalMap,roughnessMap:CONC_TEX.roughnessMap,normalScale:new THREE.Vector2(.4,.4)});matBase.envMapIntensity=.25;
const matGlass=new THREE.MeshPhysicalMaterial({color:0x0f1820,roughness:.14,metalness:0,clearcoat:1,clearcoatRoughness:.1});matGlass.envMapIntensity=1.15;
const matGlow=new THREE.MeshStandardMaterial({color:0x241f18,emissive:0xf0c891,emissiveIntensity:.62});
const matDoor=new THREE.MeshStandardMaterial({color:0x202227,roughness:.5,metalness:.2});

/* земля */
const grassMat=new THREE.MeshStandardMaterial({color:0x56683f,roughness:1,
  map:GRASS_TEX.map,normalMap:GRASS_TEX.normalMap,roughnessMap:GRASS_TEX.roughnessMap,normalScale:new THREE.Vector2(.5,.5)});grassMat.envMapIntensity=.35;
const grass=new THREE.Mesh(new THREE.CircleGeometry(60,64),grassMat);grass.rotation.x=-Math.PI/2;grass.position.y=-.03;grass.receiveShadow=true;scene.add(grass);
for(const p of [[0,2.3,9],[-6,2.3,7]]){const l=new THREE.PointLight(0xffc596,.16,20,2);l.position.set(...p);scene.add(l);}

/* параметрический дом */
let houseGroup=null;
function winPane(x,y,z,ww,wh,g){
  const fr=new THREE.Mesh(new THREE.BoxGeometry(ww+.16,wh+.16,.12),matFrame);fr.position.set(x,y,z-.03);fr.castShadow=true;g.add(fr);
  const gl=new THREE.Mesh(new THREE.BoxGeometry(ww,wh,.05),matGlass);gl.position.set(x,y,z);g.add(gl);
  const gw=new THREE.Mesh(new THREE.PlaneGeometry(ww*.68,wh*.72),matGlow);gw.position.set(x,y-wh*.08,z-.2);g.add(gw);
  const m=new THREE.Mesh(new THREE.BoxGeometry(.05,wh,.07),matFrame);m.position.set(x,y,z+.01);g.add(m);
}
function gableGeom(w,d,h){
  const s=new THREE.Shape();s.moveTo(-d/2,0);s.lineTo(d/2,0);s.lineTo(0,h);s.lineTo(-d/2,0);
  const geo=new THREE.ExtrudeGeometry(s,{depth:w,bevelEnabled:false});
  geo.translate(0,0,-w/2);geo.rotateY(Math.PI/2);return geo;
}
function buildHouse(st){
  const g=new THREE.Group();
  const per=st.area/st.floors;
  let w=clamp(Math.sqrt(per*1.4),6.5,17), d=clamp(per/w,5.5,13);
  const fh=3.1,H=fh*st.floors, mat=claddingMat(st.facade);
  const base=new THREE.Mesh(new RoundedBoxGeometry(w+.3,.6,d+.3,2,.05),matBase);base.position.y=.3;base.castShadow=base.receiveShadow=true;g.add(base);
  const walls=new THREE.Mesh(new RoundedBoxGeometry(w,H,d,3,.09),mat);walls.position.y=.6+H/2;walls.castShadow=walls.receiveShadow=true;g.add(walls);
  const wood=new THREE.Mesh(new RoundedBoxGeometry(Math.min(3.4,w*.3),H,.18,2,.05),matWood);
  wood.position.set(0,.6+H/2,d/2+.03);wood.castShadow=true;g.add(wood);
  if(st.floors===2){const band=new THREE.Mesh(new THREE.BoxGeometry(w+.14,.12,d+.14),matFrame);band.position.y=.6+fh;g.add(band);}
  const yTop=.6+H, ov=.7;
  if(st.roof==='flat'){
    const slab=new THREE.Mesh(new RoundedBoxGeometry(w+1.1,.4,d+1.1,2,.05),matRoof);slab.position.y=yTop+.2;slab.castShadow=true;g.add(slab);
    const par=new THREE.Mesh(new THREE.BoxGeometry(w+1.0,.28,d+1.0),matFrame);par.position.y=yTop+.5;g.add(par);
  }else{
    const rh=Math.min(2.6,w*.26);
    const roof=new THREE.Mesh(gableGeom(w+ov*2,d+ov*2,rh),matRoof);roof.position.y=yTop;roof.castShadow=true;g.add(roof);
    const gable=new THREE.Mesh(new THREE.BoxGeometry(Math.min(3.4,w*.3),rh*.9,.16),matWood);gable.position.set(0,yTop+rh*.42,d/2+.02);g.add(gable);
    const ch=new THREE.Mesh(new THREE.BoxGeometry(.7,1.7,.7),matBase);ch.position.set(w*.26,yTop+rh*.7,-d*.1);ch.castShadow=true;g.add(ch);
    if(st.floors===2){const gg=new THREE.Mesh(new THREE.BoxGeometry(2.0,rh*.8,.05),matGlass);gg.position.set(0,yTop+rh*.4,d/2+.11);g.add(gg);
      const gl=new THREE.Mesh(new THREE.PlaneGeometry(1.9,rh*.75),matGlow);gl.position.set(0,yTop+rh*.4,d/2+.02);g.add(gl);}
  }
  const nWin=clamp(Math.round(w/3),2,6), innerW=w*.74;
  const rows=st.floors===2?[.6+fh*.5,.6+fh+fh*.5]:[.6+fh*.5];
  rows.forEach((ry,ri)=>{for(let i=0;i<nWin;i++){
    const x=nWin===1?0:(-innerW/2+innerW/(nWin-1)*i);
    if(ri===0&&Math.abs(x)<1.3)return;
    winPane(x,ry,d/2+.08,Math.min(2.0,innerW/nWin*.76),st.floors===2?2.0:2.4,g);
  }});
  [-1,1].forEach(side=>{const sg=new THREE.Group();sg.position.set(side*(w/2),0,0);sg.rotation.y=Math.PI/2;g.add(sg);
    const rows2=st.floors===2?[.6+fh*.5,.6+fh+fh*.5]:[.6+fh*.5];
    rows2.forEach(ry=>{winPane(d*0.22,ry,0,1.3,2.0,sg);winPane(-d*0.22,ry,0,1.3,2.0,sg);});});
  const door=new THREE.Mesh(new THREE.BoxGeometry(1.2,2.4,.12),matDoor);door.position.set(0,1.2+.6,d/2+.1);g.add(door);
  const dh=new THREE.Mesh(new THREE.BoxGeometry(.07,1.1,.05),matFrame);dh.position.set(.42,1.5,d/2+.14);g.add(dh);
  if(st.terrace){const tw=Math.min(5.5,w*.55),td=d*.7,tx=w/2+tw/2+.1;
    const deck=new THREE.Mesh(new THREE.BoxGeometry(tw,.22,td),matWood);deck.position.set(tx,.5,0);deck.castShadow=deck.receiveShadow=true;g.add(deck);
    const roofT=new THREE.Mesh(new THREE.BoxGeometry(tw+.4,.16,td+.4),matRoof);roofT.position.set(tx,.6+H*.86,0);roofT.castShadow=true;g.add(roofT);
    [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(([sx,sz])=>{const p=new THREE.Mesh(new THREE.BoxGeometry(.14,H*.86,.14),matFrame);p.position.set(tx+sx*(tw/2-.2),.6+H*.43,sz*(td/2-.2));p.castShadow=true;g.add(p);});}
  if(st.garage){const gw=Math.min(5.5,w*.5),gh=Math.min(H*.8,3.2),gd=d*.78,gx=-w/2-gw/2-.1;
    const gb=new THREE.Mesh(new RoundedBoxGeometry(gw,gh,gd,2,.08),mat);gb.position.set(gx,.6+gh/2,0);gb.castShadow=gb.receiveShadow=true;g.add(gb);
    const gr=new THREE.Mesh(new THREE.BoxGeometry(gw+.5,.3,gd+.5),matRoof);gr.position.set(gx,.6+gh+.15,0);gr.castShadow=true;g.add(gr);
    const gdoor=new THREE.Mesh(new THREE.BoxGeometry(gw*.78,gh*.64,.12),matFrame);gdoor.position.set(gx,.6+gh*.34,gd/2+.06);g.add(gdoor);}
  const path=new THREE.Mesh(new THREE.BoxGeometry(1.6,.04,6),matBase);path.position.set(0,.02,d/2+3.6);path.receiveShadow=true;g.add(path);
  return {group:g,w,d,H};
}
function rebuild(){
  if(houseGroup){scene.remove(houseGroup);houseGroup.traverse(o=>{if(o.geometry)o.geometry.dispose();});}
  const r=buildHouse(state);houseGroup=r.group;scene.add(houseGroup);
  controls.target.set(0,.6+r.H*0.45,0);
}
rebuild();

/* постобработка */
let composer=null,bloom=null;
try{
  composer=new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene,camera));
  bloom=new UnrealBloomPass(new THREE.Vector2(16,9),0.36,0.5,0.86);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  composer.addPass(new SMAAPass());
}catch(e){console.warn('постобработка недоступна',e);composer=null;}

function resize(){const w=Math.max(1,stage.clientWidth),h=Math.max(1,stage.clientHeight),dpr=Math.min(2,devicePixelRatio);
  renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();
  if(composer){composer.setPixelRatio(dpr);composer.setSize(w,h);}if(bloom)bloom.setSize(w,h);}
resize();if(stage)new ResizeObserver(resize).observe(stage);
(function loop(){requestAnimationFrame(loop);controls.update();
  if(composer)composer.render();else renderer.render(scene,camera);})();

/* ---------- публичный API для калькулятора ---------- */
let READY=false, pending=null;
function applyState(p){
  if(p.area!=null) state.area=clamp(+p.area,60,400);
  if(p.floors!=null) state.floors=(+p.floors===2)?2:1;
  if(p.roof) state.roof=p.roof;
  if(p.facade) state.facade=p.facade;
  if(p.terrace!=null) state.terrace=!!p.terrace;
  if(p.garage!=null) state.garage=!!p.garage;
  rebuild();
}
window.House3D={
  get ready(){return READY;},
  update(p){ if(!p)return; pending=p; if(READY) applyState(p); }
};
READY=true;
if(pending) applyState(pending);
else if(window.__house3dReady){try{window.__house3dReady();}catch(e){}}
