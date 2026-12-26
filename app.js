
const $=id=>document.getElementById(id), say=t=>$('status').textContent=t;
const video=$('video'), cv=$('cam'), g=cv.getContext('2d');
let THREE, pose, hands, objects, stream, facing='user', show=true, running=false;
const Q={low:{w:480,h:360,pr:1,sh:false,every:15},med:{w:640,h:480,pr:1.25,sh:false,every:9},high:{w:960,h:720,pr:2,sh:true,every:5}};
let q=Q.med, mapMode=false, armedAt=0, cross=0, ready=true, rec=false, tape=[], replayAt=0, fps=0, last=performance.now();
let held=[null,null], props=[null,null], lost, lostLine, path=[], trails={15:[],16:[],27:[],28:[]}, prev=null;
let body=null, img=null, handData=[null,null], things=[], frame=0, lastTime=-1;
let renderer, scene, view, man, box, parts={};

async function load(){
  say('Loading motion capture models. The first time takes a moment.');
  THREE=await import('https://cdn.jsdelivr.net/npm/three@0.160.0/+esm');
  const V='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
  const mp=await import(V+'/vision_bundle.mjs');
  const files=await mp.FilesetResolver.forVisionTasks(V+'/wasm');
  const M='https://storage.googleapis.com/mediapipe-models/';
  const make=async(Task,path,opts)=>{
    const o=d=>({baseOptions:{modelAssetPath:M+path,delegate:d},runningMode:'VIDEO',...opts});
    try{return await Task.createFromOptions(files,o('GPU'))}
    catch{return await Task.createFromOptions(files,o('CPU'))}
  };
  pose=await make(mp.PoseLandmarker,'pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',{numPoses:1});
  hands=await make(mp.HandLandmarker,'hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',{numHands:2});
  objects=await make(mp.ObjectDetector,'object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite',{scoreThreshold:.4,maxResults:8});
  buildScene();
}

function buildScene(){
  const el=$('stage');
  renderer=new THREE.WebGLRenderer({antialias:false,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio,q.pr));
  renderer.shadowMap.enabled=q.sh;
  el.appendChild(renderer.domElement);
  scene=new THREE.Scene(); scene.background=new THREE.Color('#2a374d');
  view=new THREE.PerspectiveCamera(38,1,.1,20);
  scene.add(new THREE.HemisphereLight('#ffffff','#46506a',2));
  const sun=new THREE.DirectionalLight('#fff1dd',2); sun.position.set(2,4,3); sun.castShadow=true; scene.add(sun);
  const floor=new THREE.Mesh(new THREE.CircleGeometry(1.6,48),new THREE.MeshStandardMaterial({color:'#56627a'}));
  floor.rotation.x=-Math.PI/2; floor.receiveShadow=true; scene.add(floor);
  man=new THREE.Group(); scene.add(man);
  box=new THREE.Box3Helper(new THREE.Box3(),'#ffd23f'); scene.add(box);
  lostLine=new THREE.Line(new THREE.BufferGeometry(),new THREE.LineBasicMaterial({color:'#55e0ff'})); lostLine.frustumCulled=false; scene.add(lostLine);
}

const mat={};
function material(c){return mat[c]||(mat[c]=new THREE.MeshPhysicalMaterial({color:c,roughness:.6,sheen:.3}))}
let SKIN='#c98e6d', SHIRT='#3f7fbf', PANTS='#2c3242', SHOE='#e8e4dc', HAIR='#2b1d16';
function part(key,geo,color){
  if(!parts[key]){const m=new THREE.Mesh(geo(),material(color)); m.castShadow=true; man.add(m); parts[key]=m}
  parts[key].material=material(color); parts[key].visible=true; return parts[key];
}
function ball(key,p,r,c){const m=part(key,()=>new THREE.SphereGeometry(1,12,8),c); m.position.copy(p); m.scale.setScalar(r)}
function limb(key,a,b,r1,r2,c){
  const m=part(key,()=>new THREE.CylinderGeometry(r2/r1,1,1,10,1,true),c);
  if($('hero').value==='skeleton'){r1*=.4;r2*=.4}
  const d=b.clone().sub(a), len=d.length();
  m.position.copy(a).add(b).multiplyScalar(.5); m.scale.set(r1,len,r1);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize());
  ball(key+'a',a,r1,c); ball(key+'b',b,r2,c);
}
function orient(o,right,up){
  const y=up.clone().normalize(), z=right.clone().cross(y).normalize(), x=y.clone().cross(z);
  o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,y,z));
}

function makeHead(){
  const h=new THREE.Group();
  const add=(r,c,x,y,z,sx=1,sy=1,sz=1,geo)=>{
    const m=new THREE.Mesh(geo||new THREE.SphereGeometry(r,14,10),material(c));
    m.position.set(x,y,z); m.scale.set(sx,sy,sz); m.castShadow=true; h.add(m); return m;
  };
  add(.11,SKIN,0,0,0,.9,1.15,.95);
  add(0,HAIR,0,.015,-.008,.93,1.17,1,new THREE.SphereGeometry(.115,24,14,0,7,0,1.25)).rotation.x=-.35;
  for(const s of [-1,1]){
    add(.017,'#ffffff',s*.036,.012,.092,1,.65,.6);
    add(.008,'#3a2418',s*.036,.012,.103);
    add(.006,HAIR,s*.037,.038,.1,4,.8,1);
    add(.023,SKIN,s*.1,0,0,.5,1,.8);
  }
  add(.018,SKIN,0,-.018,.106,.8,1.4,1);
  add(.012,'#9d5450',0,-.055,.093,2.4,.6,.8);
  man.add(h); return h;
}

function drawMan(){
  const P=body, V=i=>P[i].clone(), mid=(a,b)=>V(a).add(P[b]).multiplyScalar(.5);
  Object.values(parts).forEach(m=>m.visible=false);
  const thin=$('hero').value==='skeleton'?.4:1;
  const hip=mid(23,24), sh=mid(11,12), spine=sh.clone().sub(hip);
  const torso=part('torso',()=>new THREE.LatheGeometry([[0,-.04],[.42,0],[.36,.3],[.48,.72],[.5,.9],[.3,1.02],[0,1.06]].map(p=>new THREE.Vector2(...p)),32),SHIRT);
  torso.position.copy(hip); orient(torso,V(12).sub(P[11]),spine);
  torso.scale.set(Math.max(.3,V(12).distanceTo(P[11])),spine.length(),.22);
  ball('pelvis',hip,.135*thin,PANTS);
  if(thin<1){torso.visible=false; limb('spine',hip,sh,.07,.07,SHIRT);
    for(let n=0;n<4;n++){const c=hip.clone().lerp(sh,.45+n*.15); for(const j of [11,12]) limb('rib'+n+j,c,c.clone().lerp(V(j),.75),.025,.02,SHIRT)}}
  const head=parts.head||(parts.head=makeHead()); head.visible=true;
  const ears=mid(7,8); head.position.copy(ears);
  const right=V(8).sub(P[7]).normalize(), fwd=V(0).sub(ears);
  fwd.y+=.02; orient(head,right,fwd.cross(right));
  limb('neck',sh,ears.clone().lerp(sh,.25),.055,.048,SKIN);
  [[11,13,15,0],[12,14,16,1]].forEach(([s,e,w,i])=>{
    limb('up'+i,V(s),V(e),.068,.047,SHIRT);
    limb('fore'+i,V(e),V(w),.047,.03,SKIN);
    let H=handData[i];
    if(!H){
      const d=V(w).sub(P[e]).normalize();
      limb('palm'+i,V(w),V(w).addScaledVector(d,.12),.034,.022,SKIN); return;
    }
    H=H.map(q=>q.clone().sub(H[0]).add(P[w]));
    for(let f=0;f<5;f++){
      const c=[0,1,2,3,4].map(j=>H[j?f*4+j:0]);
      for(let j=0;j<4;j++) limb(`f${i}${f}${j}`,c[j],c[j+1],j?.012:.022,j?.01:.013,SKIN);
    }
    limb('k'+i,H[5],H[17],.017,.015,SKIN);
  });
  [[23,25,27,31,0],[24,26,28,32,1]].forEach(([h,k,a,t,i])=>{
    limb('thigh'+i,V(h),V(k),.092,.06,PANTS);
    limb('shin'+i,V(k),V(a),.06,.042,PANTS);
    limb('foot'+i,V(a),V(t),.052,.042,SHOE);
  });
}

function update(res,hr){
  if(!res.worldLandmarks.length){body=img=null;return}
  img=res.landmarks[0];
  const raw=res.worldLandmarks[0].map(p=>new THREE.Vector3(-p.x,.95-p.y,-p.z));
  const seen=i=>img[i].visibility>.5;
  const hang=(i,from,dy)=>{if(!seen(i)) raw[i].copy(raw[from]).y-=dy};
  hang(13,11,.28); hang(15,13,.26); hang(14,12,.28); hang(16,14,.26);
  for(const [h,k,a,t] of [[23,25,27,31],[24,26,28,32]]){
    hang(k,h,.43); hang(a,k,.42); hang(t,a,.05); if(!seen(t)) raw[t].z+=.14;
  }
  body=body?body.map((v,i)=>v.lerp(raw[i],.55)):raw;
  handData=[null,null];
  hr.landmarks.forEach((h,n)=>{
    const dist=i=>Math.hypot(h[0].x-img[i].x,h[0].y-img[i].y);
    const i=dist(15)<dist(16)?0:1;
    if(Math.min(dist(15),dist(16))<.2) handData[i]=hr.worldLandmarks[n].map(p=>new THREE.Vector3(-p.x,-p.y,-p.z));
  });
}

function gesture(){
  const p=img, ok=p&&[13,14,15,16].every(i=>p[i].visibility>.6)&&p[15].x<p[16].x&&p[13].x>p[14].x&&p[15].y<p[23].y&&p[16].y<p[24].y;
  cross=ok?cross+1:0; if(!ok&&!armedAt) ready=true;
  if(cross>5&&ready&&!armedAt){armedAt=performance.now();ready=false}
  if(armedAt&&performance.now()-armedAt>10000) armedAt=0;
}
function armor(){
  if(!armedAt) return;
  const t=(performance.now()-armedAt)/1000, k=Math.max(.01,Math.min(1,t,10-t)), P=body;
  const A='#e9eef5', B='#17b8a6';
  const plate=(key,a,b,r,c)=>limb(key,a,a.clone().lerp(b,k),r*k,r*.8*k,c);
  [[11,13,15,23,25,27],[12,14,16,24,26,28]].forEach(([s,e,w,h,n,a],i)=>{
    ball('pad'+i,P[s],.11*k,B); plate('ga'+i,P[e],P[w],.066,A); plate('bi'+i,P[s],P[e],.078,B);
    plate('cu'+i,P[h],P[n],.11,B); plate('gr'+i,P[n],P[a],.078,A); ball('glow'+i,P[w],.055*k,'#7dfff0');
  });
  const sh=P[11].clone().add(P[12]).multiplyScalar(.5), hip=P[23].clone().add(P[24]).multiplyScalar(.5);
  plate('chest',sh,hip.clone().lerp(sh,.4),.19,A);
  const core=sh.clone().lerp(hip,.25); core.z+=.2; ball('core',core,.05*k,'#7dfff0');
  const ears=P[7].clone().add(P[8]).multiplyScalar(.5);
  ball('helm',ears,.14*k,A); const v=ears.clone().add(P[0].clone().sub(ears).normalize().multiplyScalar(.12));
  limb('visor',v.clone().add(new THREE.Vector3(-.065,.02,.02)),v.clone().add(new THREE.Vector3(.065,.02,.02)),.022*k,.022*k,'#7dfff0');
}
const center=b=>[b.originX+b.width/2,b.originY+b.height/2];
function toScene([x,y]){
  const W=video.videoWidth,H=video.videoHeight, px=i=>[img[i].x*W,img[i].y*H];
  const a=px(11),b=px(12),l=px(23),r=px(24);
  const s=Math.hypot(body[11].x-body[12].x,body[11].y-body[12].y)/(Math.hypot(a[0]-b[0],a[1]-b[1])||1);
  const h=body[23].clone().add(body[24]).multiplyScalar(.5);
  return new THREE.Vector3(h.x-(x-(l[0]+r[0])/2)*s, h.y-(y-(l[1]+r[1])/2)*s, h.z+.15);
}
function prop(name){
  const geo=/ball|apple|orange/.test(name)?new THREE.SphereGeometry(.11,14,10):/bottle|cup|vase/.test(name)?new THREE.CylinderGeometry(.04,.05,.24,12):/phone|remote|book/.test(name)?new THREE.BoxGeometry(.08,.16,.02):new THREE.BoxGeometry(.14,.14,.14);
  const m=new THREE.Mesh(geo,material(name==='sports ball'?'#f28c28':'#55e0ff')); scene.add(m); return m;
}
function track(){
  const now=performance.now(), W=video.videoWidth,H=video.videoHeight;
  [15,16].forEach((w,i)=>{
    const d=img&&things.find(d=>{const b=d.boundingBox; if(d.categories[0].categoryName==='person'||b.width>W*.6) return false;
      const x=img[w].x*W,y=img[w].y*H,m=W*.07; return x>b.originX-m&&x<b.originX+b.width+m&&y>b.originY-m&&y<b.originY+b.height+m});
    if(d) held[i]={name:d.categories[0].categoryName,seen:now};
    else if(held[i]&&now-held[i].seen>800){lost={name:held[i].name,at:now};path=[];held[i]=null}
    const name=held[i]?.name;
    if(props[i]&&props[i].userData.name!==name){scene.remove(props[i]);props[i].geometry.dispose();props[i]=null}
    if(name&&body){ if(!props[i]){props[i]=prop(name);props[i].userData.name=name}
      const dir=body[w].clone().sub(body[w-2]).normalize();
      props[i].position.copy(body[w]).addScaledVector(dir,.1); props[i].quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),dir)}
  });
}
function follow(){ // trail of a released object, from real detections only
  if(!lost||!body||performance.now()-lost.at>3000) {path=[]}
  else{const d=things.find(d=>d.categories[0].categoryName===lost.name); if(d) path.push(toScene(center(d.boundingBox)))}
  lostLine.visible=path.length>1; if(path.length>1){lostLine.geometry.dispose();lostLine.geometry=new THREE.BufferGeometry().setFromPoints(path)}
}
function hitmap(W,H,m){
  g.fillStyle='#07101c'; g.fillRect(0,0,W,H);
  if(!img) return; const p=points(img,W,H,m);
  p.forEach((a,i)=>{const sp=prev?Math.hypot(a[0]-prev[i][0],a[1]-prev[i][1]):0;
    g.fillStyle=`hsla(${Math.max(0,190-sp*9)},100%,60%,${Math.max(.2,a[2])})`; g.beginPath(); g.arc(a[0],a[1],4+Math.min(sp,18),0,7); g.fill()});
  for(const i in trails){const t=trails[i]; t.push(p[i]); if(t.length>25) t.shift(); g.strokeStyle='#55e0ff'; g.beginPath(); t.forEach(a=>g.lineTo(a[0],a[1])); g.stroke()}
  prev=p;
}
function hitbox(x,y,w,h,label,score,color){
  g.strokeStyle=g.fillStyle=color; g.lineWidth=3; g.strokeRect(x,y,w,h);
  const top=Math.max(24,y);
  g.font='600 16px Barlow,sans-serif'; g.fillText(`${label} ${Math.round(score*100)}%`,x+2,top-11);
  g.fillRect(x,top-7,w*score,5);
}
function points(list,W,H,mirror){
  return list.map(p=>[(mirror?1-p.x:p.x)*W,p.y*H,p.visibility]);
}
function drawCam(hr){
  const W=video.videoWidth,H=video.videoHeight,m=facing==='user';
  if(cv.width!==W){cv.width=W;cv.height=H}
  if(mapMode) hitmap(W,H,m);
  else{g.save(); if(m){g.translate(W,0);g.scale(-1,1)} g.drawImage(video,0,0); g.restore()}
  if(!show&&!mapMode) return;
  for(const d of things){
    const b=d.boundingBox,c=d.categories[0];
    if(c.categoryName==='person'&&img) continue;
    hitbox(m?W-b.originX-b.width:b.originX,b.originY,b.width,b.height,c.categoryName,c.score,c.categoryName==='person'?'#ffd23f':'#55e0ff');
  }
  if(img){
    const p=points(img,W,H,m), vis=p.filter(q=>q[2]>.5);
    g.strokeStyle='#fff'; g.lineWidth=2;
    for(const [a,b] of [[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28]])
      if(p[a][2]>.5&&p[b][2]>.5){g.beginPath();g.moveTo(p[a][0],p[a][1]);g.lineTo(p[b][0],p[b][1]);g.stroke()}
    if(vis.length){
      const xs=vis.map(q=>q[0]),ys=vis.map(q=>q[1]),x=Math.min(...xs),y=Math.min(...ys);
      hitbox(x,y,Math.max(...xs)-x,Math.max(...ys)-y,'you',vis.length/33,'#ffd23f');
    }
  }
  for(const h of hr.landmarks){
    const p=points(h,W,H,m),xs=p.map(q=>q[0]),ys=p.map(q=>q[1]),x=Math.min(...xs),y=Math.min(...ys);
    g.strokeStyle='#ff7ab6'; g.strokeRect(x,y,Math.max(...xs)-x,Math.max(...ys)-y);
    g.fillStyle='#ff7ab6'; p.forEach(q=>g.fillRect(q[0]-2,q[1]-2,4,4));
  }
}

function loop(){
  requestAnimationFrame(loop);
  if(!running||video.readyState<2||video.currentTime===lastTime) return;
  lastTime=video.currentTime;
  const t=performance.now(); fps=fps*.9+100/(t-last); last=t;
  if(frame%2===0||!loop.hr) loop.hr=hands.detectForVideo(video,t);
  const hr=loop.hr;
  update(pose.detectForVideo(video,t),hr);
  if(frame++%(fps<18?q.every*2:q.every)===0){things=objects.detectForVideo(video,t).detections; if(body) follow()}
  gesture(); track();
  drawCam(hr);
  const el=$('stage'),w=el.clientWidth,h=el.clientHeight;
  renderer.setSize(w,h,false); view.aspect=w/h;
  view.position.set(0,1.1,Math.max(3.4,2.4/view.aspect)); view.lookAt(0,.9,0); view.updateProjectionMatrix();
  const live=body;
  if(rec&&body){tape.push({t,joints:body.map(v=>v.toArray())}); if(tape.length>1800) rec=false}
  if(replayAt){const at=tape[0].t+(t-replayAt)*$('speed').value, f=tape.find(f=>f.t>=at);
    if(f) body=f.joints.map(a=>new THREE.Vector3(...a)); else replayAt=0}
  const hd=handData; if(replayAt) handData=[null,null];
  man.visible=!!body; if(body){drawMan(); armor()}
  handData=hd;
  $('rec').textContent=rec?'Stop recording':'Record';
  $('hud').textContent=`${Math.round(fps)} FPS`+(img?`, body ${Math.round(img.reduce((n,p)=>n+p.visibility,0)/.33)}%`:'')+(armedAt?`, armor ${Math.ceil(10-(t-armedAt)/1000)}s`:'')+held.filter(Boolean).map(h=>', holding '+h.name).join('')+(replayAt?', replaying':'');
  box.visible=show&&!!body;
  if(body) box.box.setFromPoints(body).expandByScalar(.12);
  renderer.render(scene,view); body=live;
}

async function camera(){
  stream?.getTracks().forEach(x=>x.stop());
  stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:facing,width:{ideal:q.w},height:{ideal:q.h}}});
  video.srcObject=stream; await video.play(); body=img=null;
}
$('start').onclick=async()=>{
  $('start').disabled=true;
  try{
    await camera(); if(!pose||!renderer) await load();
    running=true; say('Tracking. Move your arms and hands.');
  }catch(e){
    $('start').disabled=false;
    say('Could not start: '+e.message+'. Allow camera access, check your internet connection, and open this file in Chrome, Edge or Safari.');
  }
};
$('flip').onclick=async()=>{
  if(!running) return;
  facing=facing==='user'?'environment':'user';
  try{await camera()}catch(e){say('Could not switch camera: '+e.message)}
};
$('boxes').onclick=e=>{show=!show;e.target.textContent=show?'Hide hitboxes':'Show hitboxes'};
$('quality').onchange=async e=>{q=Q[e.target.value]; if(renderer){renderer.setPixelRatio(Math.min(devicePixelRatio,q.pr));renderer.shadowMap.enabled=q.sh;Object.values(mat).forEach(m=>m.needsUpdate=true)}
  if(running) try{await camera()}catch(x){say('Camera error: '+x.message)}};
const LOOKS={human:['#c98e6d','#3f7fbf','#2c3242','#e8e4dc','#2b1d16'],robot:['#aab4c2','#6d7a8c','#444d5c','#ffd23f','#6d7a8c'],ninja:['#c98e6d','#16181d','#101216','#8d1f2d','#16181d'],vine:['#1d2b22','#2f9e5b','#17211b','#b6e34a','#2f9e5b'],skeleton:['#ece6d5','#ece6d5','#ece6d5','#ece6d5','#ece6d5']};
$('hero').onchange=e=>{[SKIN,SHIRT,PANTS,SHOE,HAIR]=LOOKS[e.target.value]; if(parts.head){man.remove(parts.head);parts.head.traverse(o=>o.geometry?.dispose());delete parts.head}};
$('map').onclick=e=>{mapMode=!mapMode;e.target.textContent=mapMode?'Camera view':'Hit map'};
$('rec').onclick=()=>{if(!running) return say('Start the camera first.'); rec=!rec; if(rec){tape=[];replayAt=0}};
$('play').onclick=()=>{if(!tape.length) return say('Record something first.'); rec=false; replayAt=performance.now()};
$('save').onclick=()=>{if(!tape.length) return say('Record something first.'); const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([JSON.stringify(tape)],{type:'application/json'})); a.download='motion.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),1000)};
loop();
