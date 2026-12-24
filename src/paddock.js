import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeKart,animateKart,disposeKart } from './kart-art.js';
import { animateKartItems,attachKartItems } from './kart-items.js';
import { animateHubPortal, createHubPortal } from './hub/portal-mesh.js';

function lightScene(scene, intensity=2.5) {
  scene.add(new THREE.HemisphereLight(0xf8faff,0xb4aaa0,1.85));
  const light=new THREE.DirectionalLight(0xffe7bd,intensity);
  light.position.set(-24,43,-26);scene.add(light);
}
export {lightScene};
function previewEnvelope(kart){
  const result=new THREE.Box3();
  const {body,flames,hubItems}=kart.userData;
  for(const child of body.children){
    // Items worn from other games must not move the camera.
    if(child!==hubItems?.group&&!flames.some(({nozzle})=>nozzle===child))result.expandByObject(child);
  }
  return result;
}

export function createPaddock() {
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(35,2,.1,180);
  scene.background=new THREE.Color('#b8d4d0');scene.fog=new THREE.Fog('#cee0d5',35,112);lightScene(scene);
  const boxGeo=new THREE.BoxGeometry().toNonIndexed();boxGeo.deleteAttribute('uv');
  const cone4Geo=new THREE.ConeGeometry(1,1,4).toNonIndexed();cone4Geo.deleteAttribute('uv');
  const cone5Geo=new THREE.ConeGeometry(1,1,5).toNonIndexed();cone5Geo.deleteAttribute('uv');
  const staticParts=[],mat4=new THREE.Matrix4(),quat=new THREE.Quaternion(),eul=new THREE.Euler();
  const posV=new THREE.Vector3(),scaleV=new THREE.Vector3(),col=new THREE.Color();
  function pushPart(template,color,x,y,z,w,h,d,ry=0) {
    const g=template.clone();
    quat.setFromEuler(eul.set(0,ry,0));
    mat4.compose(posV.set(x,y,z),quat,scaleV.set(w,h,d));
    g.applyMatrix4(mat4);
    const n=g.attributes.position.count,colors=new Float32Array(n*3);
    col.set(color);
    for(let i=0;i<n;i++){colors[i*3]=col.r;colors[i*3+1]=col.g;colors[i*3+2]=col.b;}
    g.setAttribute('color',new THREE.BufferAttribute(colors,3));
    staticParts.push(g);
  }
  function block(color,x,y,z,w,h,d,ry=0) {
    pushPart(boxGeo,color,x,y,z,w,h,d,ry);
  }
  block('#696e70',0,-.25,0,180,.5,130);
  // Grid boxes and pit apron stripes establish the scale of the starting grid.
  for(let i=-6;i<=6;i++){
    const x=i*4.8;
    block('#eee8ce',x,.008,1.8,2.9,.015,.095);
    block('#eee8ce',x-1.42,.008,1.52,.075,.015,.55);
    block('#eee8ce',x+1.42,.008,1.52,.075,.015,.55);
  }
  for(let i=-18;i<=18;i++){
    block(i%2?'#e86241':'#e7e4cc',i*1.7,.065,5.9,1.7,.12,.80);
  }
  block('#dad4b4',0,.015,-3.1,140,.022,.08);
  block('#6c8886',0,.15,12.8,150,.32,12.5);
  for(let i=-8;i<9;i++)block(i%2?'#47655f':'#57746e',i*4,1.0,14.0,3.96,1.8,.9);
  // Faceted mountains remain legible at wide and narrow aspect ratios.
  let seed=31;const random=()=>{seed=(seed*16807)%2147483647;return seed/2147483647};
  for(let i=0;i<42;i++){
    const x=(random()-.5)*155,z=17+random()*53;
    const h=3.5+random()*15;
    const ry=random()*3,sx=6+random()*14,sz=6+random()*7;
    pushPart(cone4Geo,['#77958c','#697f74','#8d9f86','#839d8e'][i%4],x,h/2-1,z,sx,h,sz,ry);
  }
  for(let i=0;i<60;i++){
    const x=(random()-.5)*105,z=13+random()*23,h=2+random()*3;
    pushPart(cone5Geo,['#375e54','#436b5c','#587966'][i%3],x,h/2,z,h*.31,h,h*.31,0);
  }
  for(let i=-2;i<4;i++){
    const x=i*6.5;
    block('#253b3c',x,2.35,8.4,.10,4.70,.10);
    block(i%2?'#e76d4d':'#d7e6a4',x+.53,4.08,8.4,1.04,1.22,.05);
    block('#243738',x+.53,3.68,8.36,1.04,.10,.06);
  }
  const mergedStatic=mergeGeometries(staticParts);
  staticParts.forEach(g=>g.dispose());boxGeo.dispose();cone4Geo.dispose();cone5Geo.dispose();
  mergedStatic.computeVertexNormals();
  const backdrop=new THREE.Mesh(mergedStatic,new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,metalness:0,flatShading:true}));
  backdrop.name='paddockBackdrop';scene.add(backdrop);
  let kart=makeKart(0);scene.add(kart);
  let echo=null;
  function clearEcho(){if(!echo)return;disposeKart(echo);echo=null;}
  const hubPortal=createHubPortal();scene.add(hubPortal);
  const laneMat=new THREE.MeshStandardMaterial({color:'#9ef0e4',emissive:'#14584e',emissiveIntensity:.55,roughness:.45});
  const laneBox=new THREE.BoxGeometry(0.42,0.045,0.85);
  const laneParts=[];
  for(let i=0;i<6;i++){
    const slab=laneBox.clone();
    const t=i/5;
    slab.rotateY(-0.35);
    slab.translate(0.35+t*2.15,0.05,2.8-t*4.7);
    laneParts.push(slab);
  }
  laneBox.dispose();
  const lane=new THREE.Mesh(mergeGeometries(laneParts),laneMat);
  laneParts.forEach(part=>part.dispose());
  lane.name='unmapped-lane';
  lane.visible=false;
  const laneHolder=new THREE.Group();
  laneHolder.name='unmapped-lane-holder';
  laneHolder.add(lane);
  scene.add(laneHolder);
  let garage=false,rear=false;
  // The kart on show never moves, so a trail would never show either: in the garage it looks
  // as it does at a good speed. Everything else about the items stays still.
  const displaySpeed={speed:0};
  // `worn` is { trail, passenger, decal }: items from other games. The kart alone wears them,
  // not its echo, and new items do not need a new kart.
  function preview(car,driver,worn={}) {
    if(kart.userData.car===car.id&&kart.userData.character===driver.id){attachKartItems(kart,worn);return;}
    disposeKart(kart);kart=makeKart(0,car,driver);scene.add(kart);attachKartItems(kart,worn);
    clearEcho();
    if(car.id==='spacetime'){
      echo=makeKart(1,car,driver,true);
      const paint=new THREE.MeshBasicMaterial({color:'#9ef2e4',transparent:true,opacity:.28,depthWrite:false});
      echo.traverse(mesh=>{if(mesh.isMesh)mesh.material=paint;});
      echo.position.set(.22,0,.45);
      scene.add(echo);
    }
  }
  return {scene,camera,preview,setUnmappedLane(on){lane.visible=!!on;},setGarage(open){garage=open;rear=false},turn(){rear=!rear},render(renderer,time,w,h){
    const ratio=w/h;
    camera.aspect=ratio;
    const geep=kart.userData.car==='geep';
    const zoom=ratio<1.25?1.18:1;
    const hexshift=kart.userData.car==='hexshift';
    const barrage=kart.userData.car==='barrage';
    const ironhide=kart.userData.car==='ironhide';
    const crestline=kart.userData.car==='crestline';
    const manta=kart.userData.car==='manta';
    const saucer=kart.userData.car==='saucer';
    const skipper=kart.userData.car==='skipper';
    const cart=kart.userData.car==='shopping-cart';
    if(cart&&garage){
      camera.fov=27;
      camera.position.set(5.45*zoom,1.26+2.12*zoom,(rear?5.6:-5.6)*zoom);
      camera.lookAt(0,1.30,0);
    }else if(skipper&&garage){
      camera.fov=26;
      camera.position.set(6.85*zoom,1.42+1.63*zoom,(rear?5.55:-5.95)*zoom);
      camera.lookAt(0,1.42,0);
    }else if(saucer&&garage){
      camera.fov=25;
      camera.position.set(3.65*zoom,1.05+1.75*zoom,(rear?5.6:-5.6)*zoom);
      camera.lookAt(0,1.03,0);
    }else if(manta&&garage&&!rear){
      camera.fov=22;
      camera.position.set(5.25*zoom,.78+1.98*zoom,-6.40*zoom);
      camera.lookAt(0,.76,-.03);
    }else if(crestline&&garage&&!rear){
      camera.fov=24;
      camera.position.set(-6.65*zoom,1.15+1.57*zoom,-4.60*zoom);
      camera.lookAt(0,1.13,0);
    }else if(ironhide&&garage&&!rear){
      camera.fov=20.8;
      camera.position.set(-5.65*zoom,1.32+2.64*zoom,-8.20*zoom);
      camera.lookAt(0,1.32,-.06);
    }else if(barrage&&garage&&!rear){
      camera.fov=24;
      camera.position.set(5.42*zoom,.85+2.20*zoom,-5.80*zoom);
      camera.lookAt(0,.79,-.08);
    }else if(hexshift&&garage&&!rear){
      camera.fov=26;
      camera.position.set(-3.9*zoom,1.03+1.71*zoom,-6.05*zoom);
      camera.lookAt(0,1.03,-.09);
    }else if(geep&&garage&&!rear){
      // A longer lens preserves the illustrated relationship between the front and rear wheels.
      camera.fov=16.6;
      camera.position.set(6.86*zoom,.92+3.09*zoom,-8.85*zoom);
      camera.lookAt(0,.92,-.085);
    }else if(kart.userData.concept){
      const model=kart.userData.concept;
      camera.fov=garage?27:35;
      const {max,min}=kart.userData.previewBounds??=previewEnvelope(kart);
      const extent=Math.max(-model.bounds[1],model.bounds[2],model.bounds[0]*1.40,(max.y-min.y)*.86);
      const amp=Math.max(.87,extent/2.15)*zoom;
      const y=Math.max(.83,(max.y+min.y)*.43);
      const side=model.id==='forklift-rat'||model.id==='sky-mixer'?6.4:4.85;
      camera.position.set(side*amp,y+2.32*amp,(rear?6.65:-6.65)*amp);
      camera.lookAt(0,y,0);
    }else{
      camera.fov=35;
      camera.position.set((geep?4.65:-4.35)*zoom,garage?2.65:2.37,(garage&&rear?5.55:-5.95)*zoom);
      camera.lookAt(0,geep?.99:1.12,0);
    }
    // Frame the kart opposite the circuit information on wide displays.
    const shift=garage?0:ratio>1.35?.205:.04;
    camera.setViewOffset(w,h,-w*shift,h*.025,w,h);camera.updateProjectionMatrix();
    hubPortal.visible=!garage;
    if(!garage)animateHubPortal(hubPortal,time);
    kart.rotation.y=(kart.userData.concept||cart||skipper||saucer||manta||crestline||geep||hexshift||barrage||ironhide)&&garage?0:(geep?.10:-.28)+Math.sin(time*.3)*.055;
    if(echo){echo.rotation.y=kart.rotation.y;animateKart(echo,{speed:0,s:0},{tier:0},time);}
    animateKart(kart,{speed:0,s:0}, {tier:0},time);
    displaySpeed.speed=garage?34:0;
    animateKartItems(kart,displaySpeed,time,0,true);
    renderer.render(scene,camera);
  }};
}
