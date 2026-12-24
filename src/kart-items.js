import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {kartItemPlaces,plaqueMatrix} from './kart-item-places.js';

// Items a player earned in other games, worn on their own kart. They are looks only: no
// stat, no collision, and no other player sees them. The models are placeholders built in
// code until there is final art for them.
//
// They hang in one group under the kart's body, so they hop, roll and lean with it. They
// are left out of `userData.solidMeshes` and are never put under the driver, because the
// camera measures the driver's meshes. Shapes and paints are built once and shared by every
// kart; only the trail's paint, which fades with speed, belongs to one kart.

const SLOTS=['trail','passenger','decal'];
const SLOT_OF=new Map([
  ['hpos_speed_trail','trail'],
  ['pet_kennel_pup','passenger'],
  ['pet_scrapjaw','passenger'],
  ['marina_anchor','decal'],
]);

/** Names what of `worn` can be drawn on a kart, or '' when none of it can. */
export function kartItemsKey(worn) {
  let key='';
  for(const slot of SLOTS){
    const id=worn?.[slot];
    if(SLOT_OF.get(id)===slot)key+=(key&&'|')+id;
  }
  return key;
}

// ---- Models --------------------------------------------------------------------------

// One matt paint with the colors in the model, the same kind the stock karts use, so an
// item needs no shader of its own.
const paint=new T.MeshStandardMaterial({vertexColors:true,roughness:.62,flatShading:true});
const color=new T.Color();
function sculpt() {
  const pieces=[];
  function add(tint,geometry,at,turn=[0,0,0],size=[1,1,1]) {
    const piece=geometry.index?geometry.toNonIndexed():geometry.clone();
    geometry.dispose();
    piece.deleteAttribute('uv');
    piece.applyMatrix4(new T.Matrix4().compose(new T.Vector3(...at),
      new T.Quaternion().setFromEuler(new T.Euler(...turn)),new T.Vector3(...size)));
    const count=piece.attributes.position.count,colors=new Float32Array(count*3);
    color.set(tint);
    for(let i=0;i<count;i++)color.toArray(colors,i*3);
    piece.setAttribute('color',new T.BufferAttribute(colors,3));
    pieces.push(piece);
  }
  return {
    ball:(tint,at,size,detail=1,turn)=>add(tint,new T.IcosahedronGeometry(1,detail),at,turn,size),
    box:(tint,at,size,turn)=>add(tint,new T.BoxGeometry(...size),at,turn),
    rod:(tint,at,r,length,turn,r2=r,sides=8)=>add(tint,new T.CylinderGeometry(r2,r,length,sides),at,turn),
    spike:(tint,at,r,length,turn,sides=4)=>add(tint,new T.ConeGeometry(r,length,sides),at,turn),
    ring:(tint,at,r,thick,turn,sides=10,arc=2*Math.PI)=>add(tint,new T.TorusGeometry(r,thick,4,sides,arc),at,turn),
    finish(){
      const whole=mergeGeometries(pieces);
      for(const piece of pieces)piece.dispose();
      return whole;
    },
  };
}

// Both passengers stand on y 0 facing the nose of the kart (-z), inside the space that
// src/kart-item-places.js keeps free. Their pad reaches a little below, into the bodywork,
// which hides the gap that a curved deck leaves under a flat foot.
function kennelPup() {
  const m=sculpt(),fur='#d99a55',cream='#fff0d2',dark='#6b3f26',ink='#1d2226',red='#d8323c';
  m.rod('#3f6f8f',[0,-.012,0],.185,.085,undefined,.17,12);
  m.ring(cream,[0,.031,0],.165,.018,[Math.PI/2,0,0],12);
  m.ball(fur,[0,.165,.045],[.125,.145,.135]);
  m.ball(cream,[0,.165,-.045],[.085,.115,.07],0);
  m.ball(dark,[0,.215,.095],[.095,.085,.085],0);
  for(const side of [-1,1]){
    m.rod(cream,[side*.062,.085,-.095],.033,.13,undefined,.028,6);
    m.ball(cream,[side*.062,.035,-.12],[.038,.026,.05],0);
    m.ball(fur,[side*.115,.075,.05],[.05,.055,.095],0);
    m.box(dark,[side*.150,.392,.004],[.035,.165,.095],[.12,0,side*.22]);
    m.ball(ink,[side*.052,.435,-.134],[.021,.028,.014],0);
  }
  m.ring(red,[0,.292,-.012],.082,.022,[Math.PI/2+.15,0,0],10);
  m.ball('#ffcf3f',[0,.262,-.106],[.024,.026,.014],0);
  m.ball(fur,[0,.415,-.018],[.138,.122,.128]);
  m.ball(cream,[0,.378,-.128],[.068,.052,.066],0);
  m.ball(ink,[0,.402,-.192],[.026,.02,.017],0);
  // The tail stands up: from the chase camera it is what makes this a dog.
  m.rod(fur,[0,.19,.178],.034,.15,[.62,0,0],.026,6);
  m.ball(cream,[0,.276,.221],[.036,.052,.036],0);
  return m.finish();
}
function scrapjaw() {
  const m=sculpt(),rust='#b2582c',steel='#93a3ad',dark='#343b41',bone='#f2ead2',lamp='#ffd23c';
  m.rod(dark,[0,-.012,0],.185,.085,undefined,.175,10);
  for(let i=0;i<6;i++){
    const turn=i*Math.PI/3;
    m.box(steel,[Math.sin(turn)*.178,.012,Math.cos(turn)*.178],[.052,.045,.04],[0,turn,0]);
  }
  for(const side of [-1,1]){
    m.box(dark,[side*.085,.075,.02],[.06,.1,.11]);
    // The hinge is a pair of big bolts, seen from behind and from the side.
    m.rod(steel,[side*.165,.225,.105],.058,.05,[0,0,Math.PI/2],.058,6);
    // Lamps for eyes, high on the upper jaw.
    m.rod(dark,[side*.085,.468,.035],.05,.085,[Math.PI/2,0,0],.05,8);
    m.ball(lamp,[side*.085,.468,-.012],[.042,.042,.022],0);
    m.ball('#ff7b2e',[side*.085,.468,.080],[.030,.030,.012],0);
  }
  // Lower jaw: a scoop. Upper jaw: a lid, open at the front.
  m.box(rust,[0,.160,-.005],[.295,.085,.31],[.10,0,0]);
  m.box(steel,[0,.198,-.140],[.315,.045,.045],[.10,0,0]);
  m.box(rust,[0,.375,.010],[.285,.115,.27],[.38,0,0]);
  m.box(steel,[0,.417,-.112],[.305,.05,.05],[.38,0,0]);
  m.box(rust,[0,.265,.135],[.235,.20,.075],[-.12,0,0]);
  m.box(steel,[0,.262,.176],[.13,.12,.02],[-.12,0,0]);
  for(let i=-2;i<=2;i++){
    m.spike(bone,[i*.062,.250,-.146],.028,.075,[.08,Math.PI/4,0]);
    if(i<2)m.spike(bone,[(i+.5)*.062,.362,-.124],.028,.075,[Math.PI+.30,Math.PI/4,0]);
  }
  // A crooked exhaust for a tail.
  m.rod(steel,[.075,.33,.170],.024,.13,[.42,0,0],.024,6);
  m.rod(dark,[.075,.407,.200],.033,.04,[.42,0,0],.036,6);
  return m.finish();
}

// A round plaque, one across, lying in the xy plane with its face toward +z. The navy disc
// makes the anchor readable on paint of any color.
function anchorPlaque() {
  const m=sculpt(),navy='#1f4a8a',brass='#e3aa3c',cream='#fff4d8',flat=[Math.PI/2,0,0];
  m.rod(brass,[0,0,-.045],.5,.10,flat,.5,20);
  m.rod(navy,[0,0,-.035],.445,.10,flat,.445,20);
  m.ring(cream,[0,.272,.03],.066,.024,undefined,8);
  m.box(cream,[0,-.035,.028],[.075,.50,.05]);
  m.box(cream,[0,.135,.028],[.30,.068,.05]);
  for(const side of [-1,1]){
    m.box(cream,[side*.095,-.268,.028],[.215,.078,.05],[0,0,side*.32]);
    m.box(cream,[side*.235,-.170,.028],[.075,.185,.05],[0,0,-side*.42]);
    m.spike(cream,[side*.292,-.055,.028],.085,.13,[0,0,-side*.30],3);
  }
  return m.finish();
}

// Four thin streaks lying flat just above the road, one unit long and two wide, fading to
// nothing. Deep blue is the one color far from every projectile, item effect, boost, drift
// lamp and exhaust flame.
export const TRAIL_COLOR='#2020ff';
const STREAKS=[[-1,.17,1],[-.58,.09,.66],[.58,.09,.66],[1,.17,1]];
function trailStreaks() {
  const points=[],colors=[],index=[],steps=[[0,.4,0],[.12,1,1],[.5,.74,.5],[1,.1,0]];
  for(const [x,width,length] of STREAKS){
    const first=points.length/3;
    for(const [t,wide,alpha] of steps)for(const side of [-1,1]){
      points.push(x+side*width*.5*wide,0,t*length);
      colors.push(1,1,1,alpha);
    }
    for(let i=0;i<steps.length-1;i++){
      const a=first+i*2;
      index.push(a,a+2,a+1,a+1,a+2,a+3);
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(points,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,4));
  geometry.setIndex(index);
  return geometry;
}

const makers={hpos_speed_trail:trailStreaks,pet_kennel_pup:kennelPup,pet_scrapjaw:scrapjaw,marina_anchor:anchorPlaque};
const shapes=new Map();
function shapeOf(id) {
  if(!shapes.has(id))shapes.set(id,makers[id]());
  return shapes.get(id);
}
function part(id,material=paint) {
  const mesh=new T.Mesh(shapeOf(id),material);
  mesh.name=id;
  // disposeKart leaves alone what every kart shares.
  mesh.userData.sharedKartPart=true;
  return mesh;
}

// ---- Wearing them --------------------------------------------------------------------

/**
 * Puts the worn items on a kart, in place of what it wore before; nothing worn takes them
 * off. `worn` is `{ trail, passenger, decal }` of item ids or null; an id this game does
 * not draw, or one in the wrong slot, is ignored. Call it before the lighting prepares the
 * kart, so the items cast the same shadows as the rest of it.
 */
export function attachKartItems(kart,worn) {
  const a=kart.userData,key=kartItemsKey(worn);
  if((a.hubItems?.key??'')===key)return;
  disposeKartItems(kart);
  if(!key)return;
  const group=new T.Group(),places=kartItemPlaces(kart);
  group.name='hub-items';
  // Places are in metres; the Geep's whole body is drawn a little smaller.
  group.scale.setScalar(1/a.body.scale.x);
  const items=a.hubItems={key,group,trail:null,passenger:null};
  if(SLOT_OF.get(worn.trail)==='trail'){
    const {x,y,z,length}=places.trail;
    const paint=new T.MeshBasicMaterial({color:TRAIL_COLOR,vertexColors:true,transparent:true,opacity:0,
      depthWrite:false,side:T.DoubleSide,forceSinglePass:true,toneMapped:false});
    const mesh=part(worn.trail,paint);
    // The shape is shared but this paint is the kart's own, and disposeKart knows that
    // combination by the exhaust flames' flag. So the paint goes with the kart even when
    // disposeKartItems is not called first.
    mesh.userData={sharedExhaustGeometry:true};
    mesh.position.set(0,y,z);mesh.scale.set(x,1,.001);mesh.visible=false;
    items.trail={mesh,paint,y,z,length,level:0,rescues:undefined};
    group.add(mesh);
  }
  if(SLOT_OF.get(worn.passenger)==='passenger'&&places.passenger){
    const {x,y,z,size,yaw}=places.passenger,mesh=part(worn.passenger);
    mesh.position.set(x,y,z);mesh.scale.setScalar(size);
    mesh.rotation.set(0,yaw,0,'YXZ');
    items.passenger={mesh,y,size};
    group.add(mesh);
  }
  if(SLOT_OF.get(worn.decal)==='decal')for(const place of places.anchors){
    const mesh=part(worn.decal);
    plaqueMatrix(place).decompose(mesh.position,mesh.quaternion,mesh.scale);
    group.add(mesh);
  }
  a.body.add(group);
}

// The streaks lie on the road, not on the body. A kart that slides is tilted along its own
// nose, while the road under its tail is tilted along the course, so on a banked bend a trail
// fixed to the body ends under the road. This lays it in the road's plane, behind the tail.
const onRoad=new T.Quaternion(),turned=new T.Quaternion(),tilt=new T.Euler(),spot=new T.Vector3();
const UP=new T.Vector3(0,1,0);
function layTrail({mesh,y,z},kart,k) {
  const {body}=kart.userData,pitch=kart.rotation.x,roll=kart.rotation.z;
  // In flight there is no road to lie on: the trail stays with the kart.
  const slide=k.flying?0:k.yaw||0,bank=k.flying?roll:k.roadBank??roll;
  // From the road's plane to the kart's: undo the kart's tilt, then turn, tilt, and turn back.
  onRoad.setFromEuler(tilt.set(pitch,0,roll,'YXZ')).invert()
    .multiply(turned.setFromEuler(tilt.set(pitch,slide,bank,'YXZ')))
    .multiply(turned.setFromAxisAngle(UP,-slide));
  spot.set(0,y,z).applyQuaternion(onRoad);
  spot.y+=Math.max(0,k.y||0);
  // And from there to the body's, which also hops, dips and shakes.
  turned.copy(body.quaternion).invert();
  mesh.position.copy(spot.sub(body.position).applyQuaternion(turned));
  mesh.quaternion.multiplyQuaternions(turned,onRoad);
}

/**
 * Once a frame, after animateKart and with the same pose. The trail follows speed alone, never
 * boost: how much boost there is stays told by the exhaust and the sparks.
 */
export function animateKartItems(kart,k,time,renderDt,reduceMotion=false) {
  const items=kart.userData.hubItems;
  if(!items)return;
  const speed=Math.max(0,k.speed||0),{trail,passenger}=items;
  if(trail){
    // A kart that is hit, flips, rolls or falls leaves no trail, and one that was put back on
    // the road starts a new one. These cut it off: a move is over sooner than a fade.
    const cut=k.stunRemaining>0||k.tumble>0||k.trickTime>0||k.rollTime>0||!!k.fall||trail.rescues!==k.rescues;
    trail.rescues=k.rescues;
    const goal=T.MathUtils.smoothstep(speed,TRAIL_FROM,TRAIL_FULL);
    trail.level=cut?0:renderDt>0?T.MathUtils.damp(trail.level,goal,7,renderDt):goal;
    const {mesh,paint,length,level}=trail;
    mesh.visible=level>.015;
    const flicker=reduceMotion?1:1+.07*Math.sin(time*31);
    mesh.scale.z=length*(.25+.75*level)*flicker;
    paint.opacity=TRAIL_OPACITY*level;
    if(mesh.visible)layTrail(trail,kart,k);
  }
  if(passenger){
    const {mesh,y,size}=passenger;
    const pace=reduceMotion?0:Math.min(speed/45,1);
    // It bounces on its pad, never down into the bodywork, and leans with the driver in a slide.
    mesh.position.y=y+.022*size*pace*Math.abs(Math.sin(time*11));
    mesh.scale.y=size*(1+.03*pace*Math.sin(time*22));
    mesh.rotation.z=reduceMotion?0:T.MathUtils.clamp((k.slipAngle||0)*-.22+(k.steer||0)*.05*pace,-.12,.12);
  }
}
// Metres a second: a push off the line shows nothing yet, racing speed shows it all. Blue is a
// dark color, so on a dark road the streaks need to be this dense.
const TRAIL_FROM=6,TRAIL_FULL=42,TRAIL_OPACITY=.8;

/** Takes the items off again and frees what belonged to this kart alone. */
export function disposeKartItems(kart) {
  const items=kart.userData.hubItems;
  if(!items)return;
  items.group.removeFromParent();
  items.trail?.paint.dispose();
  delete kart.userData.hubItems;
}
