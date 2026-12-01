import * as T from 'three';
import {haloMaterial} from './scenery-halo.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// One shared mesh each for the housing and working head, in local metres.
// Sites are in sector coordinates so the equipment follows the road and bank.
const steel=0x536873, dark=0x243640, ivory=0xe6e0c8, orange=0xdf713f, brass=0xc39959;
const sites={
  track01:[[0,.53],[2,.34],[3,.68],[10,.45],[11,.72]],
  track02:[[0,.53],[1,.34],[6,.68],[8,.45],[10,.72]],
  track03:[[0,.53],[2,.34],[4,.68],[6,.45],[10,.72]],
  track04:[[0,.53],[1,.34],[6,.68],[8,.45],[11,.72]],
  track05:[[0,.53],[2,.34],[5,.68],[7,.45],[10,.72]],
  track06:[[0,.53],[1,.34],[7,.68],[9,.45],[10,.72]],
  track07:[[0,.53],[2,.34],[3,.47],[7,.45],[10,.72]],
  track08:[[0,.53],[1,.34],[4,.68],[6,.45],[11,.72]],
  track09:[[0,.53],[2,.34],[4,.68],[6,.83],[8,.52],[9,.46],[10,.59]],
};

function casting() {
  const parts=[];
  function add(source,color,x,y,z,rx=0,ry=0,rz=0) {
    const g=source.index?source.toNonIndexed():source;
    if(g!==source)source.dispose();
    g.deleteAttribute('uv');
    g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x,y,z);
    const rgb=new T.Color(color), values=new Float32Array(g.attributes.position.count*3);
    for(let i=0;i<values.length;i+=3)rgb.toArray(values,i);
    g.setAttribute('color',new T.BufferAttribute(values,3));
    parts.push(g);
  }
  const box=(c,x,y,z,w,h,d,rx=0,ry=0,rz=0)=>add(new T.BoxGeometry(w,h,d),c,x,y,z,rx,ry,rz);
  const drum=(c,x,y,z,top,bottom,h,rx=0)=>add(new T.CylinderGeometry(top,bottom,h,12),c,x,y,z,rx);
  const ring=(c,x,y,z,r,t,rx=0)=>add(new T.TorusGeometry(r,t,6,24),c,x,y,z,rx);
  function finish(){
    const g=mergeGeometries(parts);
    parts.forEach(part=>part.dispose());
    g.computeBoundingSphere();
    return g;
  }
  return {box,drum,ring,add,finish};
}

const instruments={
  track01(base,head){
    // Timing camera: pivoting yoke, ribbed sun shade and coaxial lenses.
    base.box(ivory,0,1.9,0,.74,3.8,.68);
    for(const x of [-.82,.82])base.box(steel,x,4.14,0,.19,1.1,.51);
    base.box(steel,0,3.72,0,1.79,.33,.56);
    head.box(0x308783,0,0,0,1.39,.97,1.56);
    head.box(dark,0,.05,.81,1.26,.72,.17);
    for(const x of [-.32,.32]){
      head.drum(steel,x,.05,.94,.255,.255,.25,Math.PI/2);
      head.drum(0x65eae3,x,.05,1.09,.168,.175,.09,Math.PI/2);
    }
    head.box(ivory,0,.56,.14,1.61,.14,1.98);
    for(let i=0;i<4;i++)head.box(dark,0,-.46,-.55+i*.29,1.51,.11,.10);
    return {name:'Split timing camera',height:4.44,light:[-.32,.05,1.16],color:0x71fff2,size:1.3,
      move:(part,t)=>{part.rotation.y=.46*Math.sin(t*.61);}};
  },
  track02(base,head){
    // The cups have an open silver interior, a rolled lip and a red shell.
    base.drum(ivory,0,2.67,0,.17,.27,5.34);
    for(let i=0;i<5;i++)base.drum(orange,0,.74+i*.86,0,.28-i*.015,.29-i*.015,.38);
    base.drum(steel,0,5.25,0,.42,.31,.36);
    head.drum(orange,0,.06,0,.33,.36,.46);
    for(let i=0;i<3;i++){
      const a=i*Math.PI*2/3, x=Math.cos(a), z=-Math.sin(a);
      head.box(steel,.82*x,0,.82*z,1.66,.13,.13,0,a);
      head.add(new T.SphereGeometry(.56,12,6,0,Math.PI*2,0,Math.PI/2),orange,1.56*x,0,1.56*z,Math.PI/2,a);
      head.add(new T.CircleGeometry(.52,12),ivory,1.56*x-.018*Math.sin(a),0,1.56*z-.018*Math.cos(a),0,Math.PI+a);
    }
    head.drum(0xffe6ad,0,.33,0,.16,.22,.16);
    return {name:'Ridge cup anemometer',height:5.51,light:[0,.41,0],color:0xffb969,size:1.45,
      move:(part,t)=>{part.rotation.y=t*1.9+.16*Math.sin(t*1.2);}};
  },
  track03(base,head){
    // A ranger signal made from bolted timber with a rotating amber reflector.
    for(const x of [-.59,.59]){
      base.box(0x825338,x,1.90,0,.28,3.80,.42);
      base.box(steel,x,.62,0,.35,.84,.47);
    }
    base.box(0x58412e,0,2.74,0,1.93,1.18,.36);
    for(const z of [-.21,.21]){
      base.box(0xdfb966,-.36,2.70,z,.82,.18,.08,0,0,.64);
      base.box(0xdfb966,.26,2.74,z,.91,.18,.08,0,0,-.63);
    }
    base.box(steel,0,3.91,0,1.93,.26,1.01);
    head.drum(dark,0,0,0,.55,.64,.24);
    head.drum(0xef9c36,0,.37,0,.42,.49,.57);
    head.box(ivory,0,.40,.41,.42,.33,.15);
    head.drum(dark,0,.72,0,.42,.60,.18);
    return {name:'Ranger avalanche beacon',height:4.10,light:[0,.40,.54],color:0xffa442,size:2.1,
      move:(part,t)=>{part.rotation.y=t*1.55;}};
  },
  track04(base,head){
    // A wrought-iron street lantern hangs from a stepped sandstone pier.
    base.drum(0x947456,0,1.7,0,.47,.64,3.4);
    for(const y of [.45,2.70,3.27])base.drum(0xd2b58b,0,y,0,.67,.65,.19);
    base.box(dark,0,3.88,0,.18,1.16,.18);
    base.box(dark,0,4.41,.54,.16,.16,1.18);
    base.box(dark,0,4.13,.42,.11,.12,.98,-.52);
    head.ring(dark,0,-.14,0,.17,.048);
    head.drum(0x70513c,0,-.51,0,.19,.68,.42);
    head.drum(0xffc169,0,-1.02,0,.50,.35,.72);
    for(let i=0;i<6;i++){
      const a=i*Math.PI/3;
      head.box(dark,.46*Math.cos(a),-1.03,.46*Math.sin(a),.078,.78,.079);
    }
    head.drum(dark,0,-1.47,0,.46,.18,.21);
    return {name:'Cloister carriage lantern',height:4.4,z:1.06,light:[0,-1.04,.31],color:0xffa24a,size:2.8,
      move:(part,t)=>{part.rotation.z=.088*Math.sin(t*1.07)+.023*Math.sin(t*1.8);}};
  },
  track05(base,head){
    // The local telemetry receiver has a concave dish, feed and three stays.
    base.drum(steel,0,1.64,0,.49,1.08,3.28);
    for(const y of [1.4,1.82,2.24])base.drum(dark,0,y,0,.81,.82,.14);
    base.drum(ivory,0,3.38,0,.81,.69,.43);
    const dish=new T.LatheGeometry([[0,0],[.48,.07],[1.01,.27],[1.54,.66],[1.58,.77],[1.46,.76],[.94,.37],[.44,.18],[0,.14]].map(p=>new T.Vector2(...p)),24);
    head.add(dish,ivory,0,.23,0,.79);
    head.drum(0x6486a4,0,.14,0,.46,.65,.38);
    // Build stays directly between rim points and the focal receiver.
    const focal=new T.Vector3(0,1.63,1.40);
    for(let i=0;i<3;i++){
      const a=i*Math.PI*2/3, rim=new T.Vector3(1.45*Math.cos(a),.71,1.45*Math.sin(a));
      rim.applyAxisAngle(new T.Vector3(1,0,0),.79).y+=.23;
      const d=focal.clone().sub(rim),mid=rim.lerp(focal,.5);
      const rod=new T.CylinderGeometry(.045,.065,d.length(),6);
      rod.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),d.normalize()));
      head.add(rod,steel,mid.x,mid.y,mid.z);
    }
    head.drum(0xf7b060,0,1.64,1.4,.22,.28,.40,.79);
    return {name:'Docking telemetry dish',height:3.65,light:[0,1.80,1.56],color:0x80eaff,size:1.9,
      move:(part,t)=>{part.rotation.y=.96*Math.sin(t*.31);}};
  },
  track06(base,head){
    // An induction spindle floats inside a fixed fork with two guide rings.
    base.drum(dark,0,1.03,0,.63,.95,2.06);
    for(const x of [-1.22,1.22]){
      base.box(0x526384,x,3.40,0,.36,3.78,.49);
      base.box(0x3ccec7,x,3.46,.27,.12,2.90,.08);
    }
    for(const y of [2.02,5.18])base.ring(0x688eaa,0,y,0,1.24,.13,Math.PI/2);
    head.add(new T.OctahedronGeometry(1.04).scale(.74,1.32,.74),0x71cfc9,0,0,0);
    head.ring(0xe69fef,0,0,0,1.03,.085,.76);
    head.ring(0x56eae4,0,0,0,.89,.085,-.76);
    return {name:'Transit induction spindle',height:3.6,light:[0,0,0],color:0x6cfff1,size:3.7,
      move:(part,t)=>{part.rotation.y=t*.93;part.position.y=3.60+.17*Math.sin(t*1.49);}};
  },
  track07(base,head){
    // A cast-iron fog signal with a flared bell, recessed throat and pilot lamp.
    base.box(0x265b61,0,1.55,0,.72,3.10,.72);
    for(const x of [-.67,.67])base.box(brass,x,3.35,0,.18,.85,.37);
    base.box(dark,0,2.98,0,1.5,.18,.62);
    head.box(0x316d70,0,0,-.32,1.04,.91,.92);
    const bell=[[.22,-.16],[.37,.44],[.92,1.13],[.97,1.29],[.80,1.27],[.27,.40]];
    head.add(new T.LatheGeometry(bell.map(([r,y])=>new T.Vector2(r,y)),12),brass,0,0,.08,Math.PI/2);
    head.add(new T.CircleGeometry(.28,12),dark,0,0,.49);
    head.box(0xffb85e,0,.59,-.38,.42,.30,.45);
    return {name:'Breakwater fog signal',height:3.67,light:[0,.74,-.38],color:0xffaa4b,size:2.65,
      move:(part,t)=>{part.rotation.y=.70*Math.sin(t*.48);}};
  },
  track08(base,head){
    // Rain feeds through a copper funnel into two alternating catch pans.
    for(const x of [-.82,.82])base.box(0x61483a,x,2.0,0,.21,4.0,.34);
    base.box(brass,0,.68,0,1.91,.18,.70);
    base.add(new T.CylinderGeometry(1.03,.15,.78,10,1,true),0x91afa1,0,4.35,0);
    base.box(0x3f756e,0,3.91,0,1.91,.15,.56);
    for(const side of [-1,1]){
      head.box(0x76a999,side*.38,0,0,.88,.14,.77,0,0,side*.30);
      head.box(brass,side*.79,.19,0,.10,.40,.78);
      for(const z of [-.38,.38])head.box(0x4f817b,side*.40,.13,z,.8,.29,.07,0,0,side*.30);
    }
    head.add(new T.CylinderGeometry(.24,.24,1.00,8),brass,0,0,0,Math.PI/2);
    return {name:'Ceiba tipping rain gauge',height:3.20,light:[0,0,.52],color:0x96ffcf,size:1.95,
      move:(part,t)=>{part.rotation.z=.32*Math.tanh(3*Math.sin(t*1.12));}};
  },
  track09(base,head){
    // A travelling survey marker with a stone plinth and a brass celestial globe.
    base.add(new T.CylinderGeometry(.54,.92,2.70,6),0xb19878,0,1.35,0);
    base.box(0x775941,0,2.83,0,1.54,.26,1.54);
    for(const x of [-.92,.92])base.box(brass,x,3.39,0,.15,1.10,.24);
    head.add(new T.RingGeometry(.93,1.04,14),brass,0,0,0,.42);
    head.add(new T.RingGeometry(.94,1.05,14),0x54a49e,0,0,0,1.22,.61);
    head.add(new T.RingGeometry(.77,.87,14),brass,0,0,0,.22,1.51);
    head.add(new T.OctahedronGeometry(.32),0xffda83,0,0,0);
    return {name:'Wonders armillary',height:3.93,light:[0,0,.12],color:0xffcd70,size:2.3,
      move:(part,t)=>{part.rotation.y=t*.60;part.rotation.z=.17*Math.sin(t*.45);}};
  }
};

export function buildCircuitInstruments(core){
  const build=instruments[core.id];
  if(!build)return null;
  const housing=casting(),head=casting();
  if(core.id!=='track09')housing.drum(dark,0,.13,0,.97,1.14,.26);
  const spec=build(housing,head);
  const group=new T.Group();group.name=spec.name+' stations';
  const housingGeometry=housing.finish(),headGeometry=head.finish();
  const metal=new T.MeshStandardMaterial({vertexColors:true,roughness:.67,metalness:.16,side:T.DoubleSide});
  const light=haloMaterial(spec.color);
  const bracket=new T.BoxGeometry(1,.51,1.74);
  const footing=new T.MeshLambertMaterial({color:steel});
  for(const [i,[index,fraction]] of sites[core.id].entries()){
    const sector=core.sections[index];
    const s=T.MathUtils.lerp(sector.start,sector.end,fraction);
    if(core.sky.laneAt(s)>=0)continue;
    const side=i%2?-1:1;
    const lateral=side*(core.widthAt(s)/2+2.85);
    const f=core.sample(s,lateral);
    const root=new T.Group();
    root.position.set(f.position.x,f.position.y-.28,f.position.z);
    root.rotation.y=Math.atan2(-f.forward.x,-f.forward.z);
    root.userData.station=s;
    const shelf=new T.Mesh(bracket,footing);
    shelf.position.set(-side*1.45,-.26,0);shelf.scale.x=5.35;
    const body=new T.Mesh(housingGeometry,metal);
    shelf.userData.sceneryTarget=true;body.userData.sceneryTarget=true;
    const rotor=new T.Mesh(headGeometry,metal);rotor.name=spec.name;
    rotor.position.set(0,spec.height,spec.z??0);
    const glow=new T.Sprite(light);
    glow.position.set(...spec.light);glow.scale.setScalar(spec.size*1.03);
    rotor.add(glow);root.add(shelf,body,rotor);group.add(root);
    rotor.userData.motionPadding=.17; // Maximum vertical travel of the induction spindle.
    rotor.userData.animateScenery=time=>{
      const t=time+i*1.43;
      spec.move(rotor,t);
      glow.scale.setScalar(spec.size*(.94+.09*Math.sin(t*2.2)));
    };
  }
  return group;
}

// A two-ended shuttle. Its bogies sample the same polyline as the guideway
// beams, keeping the cabin on curves and slopes in both directions of travel.
export function buildTransitShuttle(rail,phase){
  const coach=casting(),lamps=casting();
  coach.box(0x334558,0,1.15,0,2.95,1.32,10.6);
  coach.box(0x6998a4,0,1.71,0,3.35,.82,11.25);
  coach.box(0x263c55,0,2.39,0,2.99,1.09,9.56);
  coach.box(0x698ca1,0,3.03,0,3.17,.26,10.35);
  for(const sign of [-1,1]){
    coach.box(0x6b99a4,0,1.61,sign*5.92,3.10,.83,1.35);
    coach.box(0x3c677e,0,2.33,sign*5.24,2.91,.22,1.96,sign*.60);
    coach.box(0x223346,0,.54,sign*3.94,2.12,.71,2.4);
    for(const x of [-1.1,1.1])lamps.box(sign>0?0x97fff6:0xffa466,x,1.72,sign*6.61,.64,.17,.08);
    for(let k=0;k<6;k++){
      const z=(k-2.5)*1.54;
      coach.box(0x78b1c5,sign*1.52,2.48,z,.08,.55,1.33);
    }
    lamps.box(0x49eae1,sign*1.69,1.79,0,.065,.09,10.34);
  }
  const car=new T.Group();car.name='Transit Mile shuttle';
  car.add(new T.Mesh(coach.finish(),new T.MeshStandardMaterial({vertexColors:true,roughness:.49,metalness:.32})),
    new T.Mesh(lamps.finish(),new T.MeshBasicMaterial({vertexColors:true,toneMapped:false})));
  const lengths=[0];
  for(let i=1;i<rail.length;i++)lengths.push(lengths[i-1]+rail[i-1].distanceTo(rail[i]));
  const last=lengths.at(-1);
  const fore=new T.Vector3(),aft=new T.Vector3();
  function onRail(s,out){
    let i=1;
    while(i<rail.length-1&&lengths[i]<s)i++;
    return out.lerpVectors(rail[i-1],rail[i],(s-lengths[i-1])/(lengths[i]-lengths[i-1]));
  }
  const distanceAt=time=>7+(last-14)*(.5-.5*Math.cos(time*.27+phase));
  function update(time){
    const s=distanceAt(time);
    onRail(s+4,fore);onRail(s-4,aft);
    car.position.lerpVectors(aft,fore,.5);
    car.lookAt(fore);
  }
  // All coach poses lie within the polyline's bounds plus the cabin overhang.
  const bounds=new T.Box3().setFromPoints(rail).getBoundingSphere(new T.Sphere());
  bounds.radius+=8;
  car.userData.motionBounds=bounds;
  const coachBounds=new T.Sphere();
  car.userData.sceneryInView=(frustum,toTrack,time)=>{
    if (!frustum) return true;
    onRail(distanceAt(time),coachBounds.center);
    // The midpoint of both bogies is at most four metres from this rail sample.
    coachBounds.radius=12;
    return frustum.intersectsSphere(coachBounds.applyMatrix4(toTrack));
  };
  car.userData.animateScenery=update;
  return car;
}
