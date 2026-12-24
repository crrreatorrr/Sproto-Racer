import * as T from 'three';

// Where an item from another game goes on a car. About fifty cars share no common deck,
// hood or tail, so the place is read from the car's own model: the kart is looked at from
// above, from the chase camera and from the garage camera, each time into a small grid of
// what is nearest there. A new car needs no entry here. HAND holds the cars where the result
// looked wrong. qa/kart-items.test.js checks every car, whichever way its places were found.
//
// Everything is in metres in the kart's own frame: the road at y 0, the nose toward -z.

// By hand: `passenger` { x, y, z, size } where the search finds no deck that shows both to the
// chase camera and in the garage, where the player picks it, or one that a flight wing cuts
// through. And `rear` or `front` { at, facing, size } for an anchor seen from behind or in the
// garage that found no even surface, or only one that is hard to read. The rest is still
// worked out.
const HAND={
  needle:{rear:{at:[0,1.20,1.65],facing:[0,0,1],size:.32}},
  pogo:{passenger:{x:.4,y:.82,z:1.46,size:.86}},
  geep:{rear:{at:[0,1.21,1.672],facing:[0,0,1],size:.32}},
  hexshift:{rear:{at:[-1.01,.88,1.65],facing:[-.42,.52,.74],size:.34}},
  'shopping-cart':{passenger:{x:.63,y:.83,z:.82,size:.74},
    rear:{at:[0,1.13,1.167],facing:[0,-.29,.96],size:.36},front:{at:[.848,1.08,-.5],facing:[.96,-.28,0],size:.36}},
  skipper:{passenger:{x:.48,y:1.41,z:1.67,size:.74}},
  'track-hot-rod':{passenger:{x:-.64,y:1.03,z:-.25,size:.9},rear:{at:[.34,.887,1.46],facing:[0,.89,.46],size:.30}},
  ringrunner:{passenger:{x:.62,y:.725,z:.85,size:.74},
    rear:{at:[.45,1.6,1.085],facing:[0,.21,.98],size:.29},front:{at:[.43,1.3,-1],facing:[1,0,0],size:.34}},
  windskiff:{passenger:{x:.66,y:.47,z:.87,size:.74},rear:{at:[-.13,.95,.868],facing:[0,.12,.99],size:.29}},
  'bamboo-trike':{passenger:{x:.17,y:.80,z:1.12,size:.74},
    rear:{at:[-.15,.818,1.08],facing:[-.03,.99,.13],size:.36},front:{at:[0,1.183,-1.05],facing:[0,.96,-.27],size:.29}},
  'volt-fork':{passenger:{x:.94,y:1.03,z:-.22,size:.86},rear:{at:[.1,1.18,.80],facing:[0,.1,1],size:.36}},
  'sunny-sidecar':{passenger:{x:.65,y:.70,z:-.04,size:.86},
    rear:{at:[.675,.75,1.42],facing:[0,.78,.62],size:.32},front:{at:[1.018,.5,-.1],facing:[1,-.05,-.05],size:.29}},
  'tarmac-press':{passenger:{x:.65,y:1.17,z:1.28,size:.86},rear:{at:[0,1.24,.812],facing:[0,.12,.99],size:.34}},
  'reed-skimmer':{rear:{at:[0,.70,1.435],facing:[0,.1,.99],size:.30}},
  'market-dragster':{rear:{at:[0,1.42,1.602],facing:[0,0,1],size:.30},front:{at:[.765,1.08,-.5],facing:[.98,-.19,0],size:.36}},
  'tiki-barrel':{rear:{at:[0,.95,1.262],facing:[0,.05,1],size:.44},front:{at:[1.112,.93,-.15],facing:[1,-.05,-.12],size:.34}},
  'violet-marble':{passenger:{x:0,y:2.125,z:.5,size:.74},front:{at:[.85,1.2,.42],facing:[.97,0,-.05],size:.34}},
  'violet-orbit':{passenger:{x:.73,y:1.24,z:.89,size:1}},
  'quarry-dumper':{passenger:{x:.4,y:2.5,z:1.7,size:.74}},
  'twin-current':{passenger:{x:-.58,y:1.03,z:-.31,size:.74}},
  'steam-sprint':{passenger:{x:.71,y:1.37,z:1.66,size:.86}},
  'amber-beetle':{passenger:{x:.26,y:.44,z:1.07,size:.74}},
  'bone-wyrm':{passenger:{x:-.73,y:1.15,z:-.46,size:.86}},
  'sky-mixer':{passenger:{x:.94,y:1.05,z:1.4,size:1}},
};

export const PASSENGER_RADIUS=.25,PASSENGER_HEIGHT=.58;
// What a cell of a grid shows. Only BODY can carry an item; KEEP is body nothing may hide:
// the drift lamps, the number plate and the exhaust outlets. PLAQUE is the anchor itself.
const NOTHING=0,BODY=1,GLASS=2,WHEEL=3,DRIVER=4,KEEP=5,PLAQUE=6;

// Every driver fits in these ellipsoids, for a seat at the origin and scale 1:
// [center, radii] of the head with its hat or horns, the ears, and the seated body.
const DRIVER_SHAPE=[
  [[0,1.08,.02],[.72,.76,.66]],
  [[0,1.07,.02],[.94,.26,.24]],
  [[0,.22,-.08],[.56,.62,.61]],
];
const ball=new T.IcosahedronGeometry(1,3);
const disc=new T.CircleGeometry(.5,20);

const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),n=new T.Vector3(),p=new T.Vector3(),q=new T.Vector3();
const right=new T.Vector3(),up=new T.Vector3(),matrix=new T.Matrix4(),one=new T.Quaternion();

// ---- Looking at a car ------------------------------------------------------------------

// Each part of the car as { geometry, matrix, kind }, in the kart's frame at rest.
function partsOf(kart) {
  const {body,driver,wheels,wings,flames,moons,gem,timingLamp}=kart.userData;
  const skip=new Set([driver,wings,kart.userData.low?.group,...flames.map(f=>f.nozzle),...(moons??[])]);
  const rolling=new Set(wheels.flatMap(w=>[w,w.userData.fork]));
  const scale=body.scale.x,parts=[];
  (function walk(object,parent,kind){
    if(skip.has(object)||object.name==='hub-items')return;
    let own=parent;
    if(object!==body){
      own=parent.clone().multiply(new T.Matrix4().compose(object.position,object.quaternion,object.scale));
    }
    if(rolling.has(object)||object===gem)kind=WHEEL;
    if(object.isMesh){
      const m=object.material;
      const keep=m===timingLamp||object.userData.kartPlate||object.name==='exhaust-hardware';
      parts.push({geometry:object.geometry,matrix:own,kind:kind??(keep?KEEP:m.transparent?GLASS:BODY)});
    }
    for(const child of object.children)walk(child,own,kind);
  })(body,new T.Matrix4().makeScale(scale,scale,scale),null);
  return parts;
}
function driverParts(kart) {
  const {driver,driverHeight,body}=kart.userData,scale=body.scale.x,size=driver.scale.x*scale;
  const seat=new T.Vector3(driver.position.x,driverHeight,driver.position.z).multiplyScalar(scale);
  return DRIVER_SHAPE.map(([center,radii])=>{
    const at=new T.Vector3(...center).multiplyScalar(size).add(seat);
    const reach=new T.Vector3(...radii).multiplyScalar(size);
    return {geometry:ball,kind:DRIVER,at,reach,
      matrix:new T.Matrix4().compose(at,one,reach)};
  });
}

// A grid over a view. `lens` true is a camera (x/depth, y/depth); false looks straight down.
function grid(toView,lens,x0,x1,y0,y1,cell) {
  const w=Math.ceil((x1-x0)/cell),h=Math.ceil((y1-y0)/cell);
  return {toView,fromView:toView.clone().invert(),lens,x0,y0,cell,w,h,
    near:new Float32Array(w*h).fill(-Infinity),kind:new Uint8Array(w*h),normal:new Float32Array(w*h*3)};
}
const lookingDown=()=>grid(new T.Matrix4().set(1,0,0,0, 0,0,-1,0, 0,1,0,0, 0,0,0,1),false,-1.65,1.65,-2.85,2.85,.03);
function camera(from,to,cell) {
  const view=new T.Matrix4().lookAt(from,to,new T.Vector3(0,1,0)).setPosition(from).invert();
  const reach=2.35/from.distanceTo(to);
  return grid(view,true,-reach,reach,-reach,reach,cell);
}

// Draws one part into a grid, keeping the nearest surface of each cell.
let flat=new Float32Array(3000);
function draw(view,{geometry,matrix:place,kind}) {
  const {position}=geometry.attributes,{index}=geometry,{lens,x0,y0,cell,w,h,near}=view;
  const e=matrix.multiplyMatrices(view.toView,place).elements,count=position.count;
  if(flat.length<count*3)flat=new Float32Array(count*3);
  for(let i=0;i<count;i++){
    const x=position.getX(i),y=position.getY(i),z=position.getZ(i);
    flat[i*3]=e[0]*x+e[4]*y+e[8]*z+e[12];
    flat[i*3+1]=e[1]*x+e[5]*y+e[9]*z+e[13];
    flat[i*3+2]=e[2]*x+e[6]*y+e[10]*z+e[14];
  }
  const corners=index?index.count:count;
  for(let i=0;i+2<corners;i+=3){
    const i0=3*(index?index.getX(i):i),i1=3*(index?index.getX(i+1):i+1),i2=3*(index?index.getX(i+2):i+2);
    // Nearness falls off evenly across the grid: 1/depth for a camera, height from above.
    const k0=lens?-1/flat[i0+2]:flat[i0+2],k1=lens?-1/flat[i1+2]:flat[i1+2],k2=lens?-1/flat[i2+2]:flat[i2+2];
    const s0=lens?k0:1,s1=lens?k1:1,s2=lens?k2:1;
    const ax=(flat[i0]*s0-x0)/cell-.5,ay=(flat[i0+1]*s0-y0)/cell-.5;
    const bx=(flat[i1]*s1-x0)/cell-.5,by=(flat[i1+1]*s1-y0)/cell-.5;
    const cx=(flat[i2]*s2-x0)/cell-.5,cy=(flat[i2+1]*s2-y0)/cell-.5;
    const area=(bx-ax)*(cy-ay)-(cx-ax)*(by-ay);
    if(Math.abs(area)<1e-9)continue;
    const loX=Math.max(0,Math.ceil(Math.min(ax,bx,cx))),hiX=Math.min(w-1,Math.floor(Math.max(ax,bx,cx)));
    const loY=Math.max(0,Math.ceil(Math.min(ay,by,cy))),hiY=Math.min(h-1,Math.floor(Math.max(ay,by,cy)));
    let nx=0,ny=0,nz=0,ready=false;
    for(let y=loY;y<=hiY;y++)for(let x=loX;x<=hiX;x++){
      const u=((bx-x)*(cy-y)-(cx-x)*(by-y))/area,v=((cx-x)*(ay-y)-(ax-x)*(cy-y))/area,t=1-u-v;
      if(u<0||v<0||t<0)continue;
      const at=y*w+x,key=u*k0+v*k1+t*k2;
      if(key<=near[at])continue;
      if(!ready){
        a.fromArray(flat,i0);b.fromArray(flat,i1);c.fromArray(flat,i2);
        n.subVectors(b,a).cross(q.subVectors(c,a)).normalize();
        // The side of the surface that is seen.
        if(lens?n.dot(a)>0:n.z<0)n.negate();
        ({x:nx,y:ny,z:nz}=n);ready=true;
      }
      near[at]=key;view.kind[at]=kind;
      view.normal[at*3]=nx;view.normal[at*3+1]=ny;view.normal[at*3+2]=nz;
    }
  }
}
function cellPoint(view,x,y,out) {
  const key=view.near[y*view.w+x],depth=view.lens?1/key:1;
  out.set((view.x0+(x+.5)*view.cell)*depth,(view.y0+(y+.5)*view.cell)*depth,view.lens?-depth:key);
  return out.applyMatrix4(view.fromView);
}
const cellNormal=(view,x,y,out)=>out.fromArray(view.normal,(y*view.w+x)*3).transformDirection(view.fromView);

// ---- The passenger ---------------------------------------------------------------------

// The cells a passenger standing at (x,y,z) would take up in a camera's picture.
function coverage(view,x,y,z,size,seen) {
  const radius=PASSENGER_RADIUS*size,height=PASSENGER_HEIGHT*size;
  p.set(x,y+height*.5,z).applyMatrix4(view.toView);
  const near=-1/(p.z+radius*.6),{cell,w,h}=view;
  const cx=p.x*near,cy=p.y*near,rx=radius*near,ry=height*.5*near;
  const x0=Math.max(0,Math.round((cx-rx-view.x0)/cell)),x1=Math.min(w,Math.round((cx+rx-view.x0)/cell));
  const y0=Math.max(0,Math.round((cy-ry-view.y0)/cell)),y1=Math.min(h,Math.round((cy+ry-view.y0)/cell));
  seen.total=1;seen.shown=seen.driver=seen.keep=seen.plaque=seen.sky=0;
  for(let j=y0;j<y1;j++)for(let i=x0;i<x1;i++){
    const at=j*w+i,kind=view.kind[at];
    seen.total++;
    if(kind===NOTHING){seen.shown++;seen.sky++;continue;}
    // Glass in front does not hide the passenger.
    if(view.near[at]>near&&kind!==GLASS)continue;
    seen.shown++;
    if(kind===DRIVER)seen.driver++;
    if(kind===KEEP)seen.keep++;
    if(kind===PLAQUE)seen.plaque++;
  }
  return seen;
}
const count=(view,kind)=>Math.max(1,view.kind.reduce((sum,k)=>sum+(k===kind),0));

// The best place to stand for one size of passenger. A higher score is a better view of it
// from the chase camera first and the garage second, near the driver but not over them.
function standing({above,chase,garage},drivers,size) {
  const {w,h,cell,near,kind}=above,seen={};
  const radius=PASSENGER_RADIUS*size,height=PASSENGER_HEIGHT*size;
  const pad=Math.max(2,Math.round(radius*.6/cell)),room=Math.ceil((radius+.02)/cell);
  const chaseDriver=count(chase,DRIVER),garageDriver=count(garage,DRIVER);
  const chasePlaque=count(chase,PLAQUE),garagePlaque=count(garage,PLAQUE);
  let best=null;
  for(let y=room;y<h-room;y+=2)candidate:for(let x=room;x<w-room;x+=2){
    if(kind[y*w+x]!==BODY)continue;
    // It stands on the highest point under its pad, and most of the pad has to be carried.
    let base=-Infinity,cells=0,carried=0;
    for(let j=-pad;j<=pad;j++)for(let i=-pad;i<=pad;i++){
      if(i*i+j*j>pad*pad)continue;
      const at=(y+j)*w+x+i;cells++;
      if(kind[at]===BODY)base=Math.max(base,near[at]);
    }
    if(base<.3)continue;
    for(let j=-room;j<=room;j++)for(let i=-room;i<=room;i++){
      const far=i*i+j*j,at=(y+j)*w+x+i;
      if(far>room*room)continue;
      if(far<=pad*pad&&kind[at]===BODY&&near[at]>base-.045)carried++;
      // Nothing of the car may reach into it. Wheels also move with the suspension.
      if(near[at]>base+(kind[at]===WHEEL?-.12:.03))continue candidate;
    }
    if(carried<cells*.72)continue;
    const px=above.x0+(x+.5)*cell,pz=-(above.y0+(y+.5)*cell);
    // Clear of every driver, with room for the driver to lean in a slide.
    for(const {at,reach} of drivers)for(let s=0;s<=2;s++){
      const dy=(base+height*s/2-at.y)/(reach.y+.03);
      const gap=Math.max(0,Math.hypot((px-at.x)/reach.x,(pz-at.z)/reach.z)-(radius+.05)/Math.min(reach.x,reach.z));
      if(gap*gap+dy*dy<1)continue candidate;
    }
    // How far down the road its top stands in the way: 0 is the horizon.
    const horizon=(CHASE.y-base-height)/(CHASE.z-pz);
    if(horizon<.16)continue;
    coverage(chase,px,base,pz,size,seen);
    const hidden=seen.driver/chaseDriver;
    if(hidden>.07||seen.keep>2)continue;
    let score=1.8*seen.shown/seen.total-7*hidden-2*seen.plaque/chasePlaque-.35*seen.sky/seen.total-9*Math.max(0,.20-horizon)
      -.10*Math.hypot(px-drivers[0].at.x,pz-drivers[0].at.z)+.25*carried/cells-1.3*(1-size);
    coverage(garage,px,base,pz,size,seen);
    score+=.55*seen.shown/seen.total-3*seen.driver/garageDriver-seen.plaque/garagePlaque;
    if(!best||score>best.score)best={score,x:px,y:base,z:pz,size};
  }
  return best;
}
const PASSENGER_SIZES=[1,.86,.74];
function findPassenger(views,drivers) {
  let best=null;
  for(const size of PASSENGER_SIZES){
    const found=standing(views,drivers,size);
    if(found&&(!best||found.score>best.score))best=found;
  }
  return best;
}

// ---- The anchor ------------------------------------------------------------------------

const ANCHOR_SIZES=[.60,.52,.44,.36,.29];
const RING=Array.from({length:12},(_,i)=>[Math.cos(i*Math.PI/6),Math.sin(i*Math.PI/6)]);
// The biggest even spot that faces a camera, in view of it. `eye` is where that camera is.
function findAnchor(view,eye) {
  const {w,h,kind,cell}=view;
  let best=null,top=0;
  // What the plaque may not hide, even where it reaches past the surface it lies on.
  const keep=[];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(kind[y*w+x]===KEEP)keep.push(cellPoint(view,x,y,new T.Vector3()));
  const normal=new T.Vector3(),center=new T.Vector3(),sight=new T.Vector3();
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    if(kind[y*w+x]!==BODY)continue;
    cellPoint(view,x,y,center);cellNormal(view,x,y,normal);
    const facing=normal.dot(sight.subVectors(eye,center).normalize());
    if(facing<.25||center.y<.3)continue;
    uprightOn(normal,sight,up,right);
    size:for(const size of ANCHOR_SIZES){
      const score=size*(facing-.1)-.06*Math.abs(center.x);
      if(score<=top)break;
      // The whole plaque has to lie on one even surface with nothing in front of it.
      let low=0,high=0;
      for(const reach of [.5,1])for(const [cos,sin] of RING){
        p.copy(center).addScaledVector(right,cos*size*.5*reach).addScaledVector(up,sin*size*.5*reach);
        q.copy(p).applyMatrix4(view.toView);
        const i=Math.floor((-q.x/q.z-view.x0)/cell),j=Math.floor((-q.y/q.z-view.y0)/cell);
        if(i<0||j<0||i>=w||j>=h||kind[j*w+i]!==BODY)continue size;
        if(cellNormal(view,i,j,q).dot(normal)<.92)continue size;
        const off=cellPoint(view,i,j,q).sub(center).dot(normal);
        low=Math.min(low,off);high=Math.max(high,off);
      }
      if(high>.02||high-low>PLAQUE_DEPTH*size)continue;
      // Its face clears the highest point under it; its thickness reaches down to the rest.
      const position=center.clone().addScaledVector(normal,high);
      if(keep.some(at=>hides(position,normal,size,eye,at)))continue;
      top=score;
      best={position,normal:normal.clone(),up:up.clone(),size};
      break;
    }
  }
  return best;
}
// Whether a plaque stands between the eye and a point.
function hides(position,normal,size,eye,at) {
  const reach=normal.dot(p.subVectors(position,eye))/normal.dot(q.subVectors(at,eye));
  // A grid cell is a few centimeters wide, and `at` is its middle. A lamp that comes through
  // the plaque counts as hidden too.
  return reach>0&&reach<1.005&&q.multiplyScalar(reach).distanceTo(p)<size*.5+.035;
}
// How far a plaque one across reaches behind its face (src/kart-items.js).
const PLAQUE_DEPTH=.09;
// The two directions of a plaque on a surface, upright for whoever looks along `sight`.
function uprightOn(normal,sight,up,right) {
  up.set(0,1,0).addScaledVector(sight,-sight.y);
  up.addScaledVector(normal,-up.dot(normal)).normalize();
  right.crossVectors(up,normal);
}
/** Where a plaque that lies in the xy plane, one across, goes for a place found here. */
export function plaqueMatrix({position,normal,up,size},out=new T.Matrix4()) {
  return out.makeBasis(right.crossVectors(up,normal),up,normal).scale(p.setScalar(size)).setPosition(position);
}
function plaque({at,facing,size},eye) {
  const position=new T.Vector3(...at),normal=new T.Vector3(...facing).normalize(),up=new T.Vector3();
  uprightOn(normal,new T.Vector3().subVectors(eye,position).normalize(),up,new T.Vector3());
  return {position,normal,up,size};
}

// ---- The trail -------------------------------------------------------------------------

// Where the car ends, and how wide it is over its last metre or so.
function findTail({w,h,cell,kind,x0,y0}) {
  let tail=0,half=0;
  // Rows run from the back of the car to the front.
  for(let y=0;y<h&&(!tail||y<tail+40);y++)for(let x=0;x<w;x++){
    if(kind[y*w+x]===NOTHING||kind[y*w+x]===GLASS)continue;
    tail||=y;
    half=Math.max(half,Math.abs(x0+(x+.5)*cell));
  }
  const z=-(y0+tail*cell)-.12;
  // A trap this kart drops lands 3.5 m behind its middle; the trail ends before that.
  return {x:T.MathUtils.clamp(half*.84,.34,1.02),y:.14,z,length:T.MathUtils.clamp(3.45-z,1,1.8)};
}

// ---- All of it -------------------------------------------------------------------------

// The chase camera at racing speed (src/chase-camera.js).
const CHASE=new T.Vector3(0,3.75,9.2);
// The garage shows most cars from the front right and these from the front left (src/paddock.js).
const SHOWN_LEFT=new Set(['apex','needle','pogo','gecko','relay','spacetime','hexshift','ironhide','crestline']);

const known=new Map();
/** The places on this kart's car, the same for every kart and driver of it. Not to be changed. */
export function kartItemPlaces(kart) {
  const {car}=kart.userData;
  if(!known.has(car))known.set(car,findPlaces(kart));
  return known.get(car);
}
function findPlaces(kart) {
  const {car}=kart.userData,byHand=HAND[car],side=SHOWN_LEFT.has(car)?-1:1;
  const parts=partsOf(kart),drivers=driverParts(kart);
  const showroom=new T.Vector3(5*side,3.2,-6.4),middle=new T.Vector3(0,1,0);
  const views={above:lookingDown(),chase:camera(CHASE,middle,.0045),garage:camera(showroom,middle,.0055)};
  for(const part of parts)for(const view of Object.values(views))draw(view,part);
  for(const part of drivers){draw(views.chase,part);draw(views.garage,part);}
  const anchors=[byHand?.rear?plaque(byHand.rear,CHASE):findAnchor(views.chase,CHASE),
    byHand?.front?plaque(byHand.front,showroom):findAnchor(views.garage,showroom)].filter(Boolean);
  // Both can be worn at once, so the passenger looks for a place that leaves the anchors in view.
  for(const anchor of anchors)for(const view of Object.values(views)){
    draw(view,{geometry:disc,kind:PLAQUE,matrix:plaqueMatrix(anchor)});
  }
  const passenger=byHand?.passenger??findPassenger(views,drivers);
  return {anchors,trail:findTail(views.above),
    // It looks ahead and a little to the side the garage shows.
    passenger:passenger&&{...passenger,yaw:passenger.yaw??-.55*side}};
}
