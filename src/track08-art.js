import {twinCascade} from './rainforest-cascade.js';
import {addRainforestFoliage} from './rainforest-foliage.js';
import {ceiba,crown} from './ceiba-trees.js';
import {forestMaterial} from './forest-material.js';
import {addOrchidTunnel} from './orchid-tunnel.js';
import {addThickets} from './canopy-thickets.js';
import {scenery} from './stage-scenery.js';
import {stageHorizon} from './stage-horizon.js';

const TAU=Math.PI*2, floor=-6.28;
const green=[0x254e3b,0x39653b,0x548342,0x749743,0x9eb74d];
const bark=[0x584d37,0x776044,0x8b7951], moss=0x88983c;
const rock=[0x445b56,0x536c62,0x62776a,0x7a8a6d];
const wave=Math.sin;
function fern(m,x,y,z,size,angle){
  m.surface(0);
  for(let i=0;i<6;i++){
    const a=angle+i*TAU/6,L=size*(.77+.06*(i%4)),dx=Math.cos(a)*L,dz=Math.sin(a)*L;
    const p=(f,w,h)=>[x+dx*f-dz*w,y+h*size,z+dz*f+dx*w];
    const ridge=p(.52,0,.55),tip=p(1,0,.18);
    m.tri(p(0,0,0),p(.4,.13,.35),ridge,green[2+i%2]);m.tri(p(0,0,0),ridge,p(.4,-.13,.35),green[1]);
    m.tri(ridge,p(.4,.13,.35),tip,green[3]);m.tri(ridge,tip,p(.4,-.13,.35),green[2]);
    for(const f of [.38,.63])for(const sign of [-1,1])
      m.tri(p(f,0,.50*(1-Math.abs(f-.52))),p(f+.23,.16*sign*(1-f*.6),.24),p(f+.16,0,.4),green[i%2+2]);
  }
}
function crag(m,x,z,y,rx,rz,h,seed){
  m.surface(3);
  // Split the face into tilted beds with recessed seams and an overhanging
  // fern-covered cap. The wet vertical scarps carry a fine slate grain.
  const n=8,t=seed*.91,levels=[[0,1],[.37,1.01],[.47,.94],[.51,.96],[.81,.84],[.90,.85],[1,.75]];
  let prev;
  for(let j=0;j<levels.length;j++){
    const [u,r]=levels[j],row=Array.from({length:n},(_,k)=>{
      const a=t+k*TAU/n,f=1+.06*Math.sin(a*3.3+seed);
      return [x+Math.cos(a)*rx*r*f+rx*.035*Math.sin(j*1.3),y+h*u+(j>0&&j<levels.length-1?.65*Math.sin(k*.77+seed):0),
        z+Math.sin(a)*rz*r*f];
    });
    if(prev)for(let k=0;k<n;k++)m.quad(prev[k],prev[(k+1)%n],row[(k+1)%n],row[k],j===6?0x698448:j===3?0x3e5555:rock[(k+seed)%4],.96+.05*Math.sin(k+j));
    prev=row;
  }
  for(let k=0;k<n;k++)m.tri(prev[k],prev[(k+1)%n],[x,y+h,z],moss);
}
function falls(m,base){
  // Continuous weathered shelf behind the moving water. Each lip is carved
  // lower in the channel and higher out at the abutments of the hanging bridge.
  m.surface(3);
  let previous;
  const strips=[[-31,0],[-23,21],[-14,29],[-5.2,28.05],[-2.2,27.35],[-3.3,23.5],
    [-1.2,16.9],[1.25,14.5],[8.2,14.1],[14.9,12.7],[16.5,12.1],[15.2,9],[17.0,4.8],[20.5,1.1],[24.2,-.4]];
  for(let j=0;j<=17;j++){
    const u=j/17,x=(u-.5)*74,edge=Math.min(1,Math.max(0,(1-Math.abs(2*u-1))*4.4));
    const row=strips.map(([z,h],k)=>{
      const shoulder=Math.min(1,Math.max(0,(Math.abs(x-(k<7?-3:5))-10)/11));
      const tilt=(2.1*Math.sin(x*.23)+1.28*Math.cos(x*.61+k*.38))*shoulder*edge;
      const lateral=x*(.92+.08*Math.sin(k*.48+.6))+.35*Math.sin(j*.9+k);
      return [lateral,base+edge*(h+tilt+(k>0&&k<9?shoulder*5.3:0)),z+(k===0?2.1:1.15)*shoulder*Math.sin(j*.61+k*.38)];
    });
    if(previous)for(let k=0;k<row.length-1;k++){
      const green=k===1||k===2||k===7||k===8;
      const tone=green?(k===1?0x618348:0x799151):[0x65736c,0x718180,0x566b72,0x6c7677][(j+Math.floor(k*.6))%4];
      m.quad(previous[k],previous[k+1],row[k+1],row[k],tone,.97+.045*Math.sin(k+j*.6));
    }
    previous=row;
  }
  // Roots and bushy boughs grow from both rims and the upstream tree line.
  // Keep the bright cascade, the bridge deck and the arches between posts open.
  for(const side of [-1,1]){
    for(let j=0;j<4;j++){
      const x=side*(16+j*3.7),z=-11-j*1.6,h=30.8+(j%3)*.7;
      m.surface(1);m.bar([x,h-5,z],[x+.39,h+3.7,z+.58],.56,bark[0],4);
      crown(m,x+.39,h+4,z+.58,5.3+j*.42,4.2,j+side,'grove');
      if(j===0||j===3)crown(m,x+side*3.1,base+16.1,11+j*.4,4.6,2.35,j+3,'understory');
    }
  }
  m.surface(0);
  m.loft(4,22,[[base-.26,24,10,0x78c7b8],[base-.20,22,8,0x4cafa9],[base-.12,16,6,0x81d4cb]],12);
  m.surface(3);
  // The stratified cliff breaks into angular columns beside both water curtains.
  for(const [x,z,w,h] of [[-18,14,4.9,11.6],[19,17,4.2,12.3],[25,14,5.5,9],[-27,9,4.4,9.6],[-17,-2,5,24],[16,-2,5.2,22]]){
    m.loft(x,z,[[base,w,w*.55,0x596975],[base+h*.40,w*.93,w*.58,0x7d8177,.5],
      [base+h*.48,w*.91,w*.60,0x536b70,.5],[base+h*.78,w*.78,w*.57,0x727f78,.2],
      [base+h,w*.66,w*.52,0x81964d,-.2]],5,x*.13);
  }
  for(const x of [-25,24])fern(m,x,base+14,9,4.3,x*.17);
}
function bridge(m,base){
  m.surface(2);
  const deck=(t,z)=>[(t-.5)*58,base+37.5-5.7*4*t*(1-t),z];
  for(const x of [-29,29]){
    crag(m,x,-6,base,10.6,11.5,34.8,3);
    m.surface(2);
    for(const z of [-10,-3]){
      m.bar([x,base+34,z],[x,base+44.5,z],.76,bark[0],5);
      m.bar([x-3,base+34,z],[x,base+41,z],.41,bark[1],4);
    }
    m.bar([x,base+44,-10],[x,base+44,-3],.69,bark[0],5);
  }
  for(let i=0;i<22;i++){
    const t=(i+.5)/22,p=deck(t,-6.5);m.box(...p,2.7,.54,6.48,i%3===0?0x836342:0x9b7752);
  }
  for(const z of [-9.6,-3.4]){
    for(let i=0;i<12;i++){
      const a=deck(i/12,z),e=deck((i+1)/12,z);
      const height=t=>3.5+2.15*Math.pow(Math.abs(t-.5)*2,3);
      const raised=(p,h)=>[p[0],p[1]+h,p[2]];
      m.bar(raised(a,height(i/12)),raised(e,height((i+1)/12)),.23,bark[1]);
      m.bar(a,raised(a,height(i/12)),.115,0x5e6448);
    }
  }
}
function cameraYaw(core,s,site){
  const f={};core.evalFrame(s-120,f);return Math.atan2(f.centerX-site.x,f.centerZ-site.z);
}
// A forested ridge sits beyond the river, with low banks in front and taller
// growth behind the bridge. Keep the entire ridge and crowns away from all roads.
function riverbankForest(b,core,site,base,yaw,size){
  const m=b.model(site.x,floor,site.z,yaw),symmetry=site.s*.003;
  let prev;
  for(let i=0;i<=21;i++){
    const u=i/21,x=(u-.5)*385*size,body=Math.pow(Math.sin(Math.PI*u),.64);
    const z=-95*size-13*Math.sin(i*.61+symmetry);
    const h=(base-floor+34*size+11*Math.cos(i*.94+symmetry))*body;
    const [wx,,wz]=m.localToWorld([x,0,z]);
    const safe=!core.nodes.some(n=>Math.hypot(n.p.x-wx,n.p.z-wz)<58*size+26);
    if(!safe){prev=null;continue;}
    const row=[[x,0,z+45*size],[x+1,h*.50,z+28*size],[x+3,h*.86,z+11*size],[x,h,z],[x-3,h*.61,z-22*size],[x,0,z-44*size]];
    m.surface(4);
    if(prev)for(let j=0;j<5;j++)m.quad(prev[j],prev[j+1],row[j+1],row[j],[0x56714b,0x627a4d,0x6b844c,0x698454,0x57764e][j]);
    prev=row;
    if(body<.23)continue;
    for(let k=0;k<2;k++){
      const xx=x+(k?4:-3)*size,zz=z+(k?4:-5),stature=(5.5+(i*7+k*5)%8)*size;
      m.surface(1);m.bar([xx,h*.81,zz],[xx+.34,h+stature,zz],.69*size,bark[i%3],3);
      crown(m,xx+.34,h+stature,zz,(9.1+2.2*k)*size,(8+k)*size,i*.77+k,'grove');
    }
  }
}
export function buildTrackArt(core){
  const b=scenery(core,'Ceiba Run rainforest',forestMaterial());
  b.group.add(stageHorizon('forest-horizon'));
  for(const [sec,u,side,size] of [[0,.50,1,1.32],[8,.38,-1,2.25],[10,.77,1,1.12]]){
    const s=b.at(sec,u),site=b.place(s,side*(size*45+22),size*45,'Twin falls and canopy footbridge',{landmark:true});
    if(!site)continue;
    const base=Math.max(floor,site.deck-13),m=b.model(site.x,base,site.z,cameraYaw(core,s,site),size);
    if(base>floor)crag(m,0,-2,(floor-base)/size,47,36,(base-floor)/size+.4,2);
    falls(m,0);bridge(m,0);
    riverbankForest(b,core,site,base,cameraYaw(core,s,site),size);
    b.group.add(twinCascade(site.x,site.z,base,cameraYaw(core,s,site),size));
  }
  const heightAt=(s,offset)=>{const f={};core.evalFrame(s,f);return Math.max(floor, f.centerY-4.3-Math.max(0,offset-37)*.17);};
  // Variable-width earthen banks connect the road to the forest on every
  // lowland leg. The falls and the flight corridor open onto the sunken gorge.
  const interval=40,n=Math.ceil(core.length/interval);
  for(const side of [-1,1]){
    let previous;
    for(let i=0;i<=n;i++){
      const s=Math.min(i*core.length/n,core.length-.001),f={};core.evalFrame(s,f);
      const hwidth=f.width/2;
      const opening=f.index>=7&&f.index<=8;
      const bank=opening?.19:1;
      const W=57+12*wave(s*.034)+10*wave(s*.013+side);
      const row=[[hwidth-3,(f.centerY-4.4-floor)*bank+floor],[hwidth+2,(f.centerY-3.95-floor)*bank+floor],
        [hwidth+W*.51,(heightAt(s,hwidth+W*.51)-floor)*bank+floor],
        [hwidth+W,(heightAt(s,hwidth+W)-floor)*bank+floor],[hwidth+W*1.50,floor+.01]].map(([off,h])=>[f.centerX+f.rightX*side*off,h,f.centerZ+f.rightZ*side*off]);
      const m=b.model(f.centerX,0,f.centerZ),local=p=>[p[0]-f.centerX,p[1],p[2]-f.centerZ];
      m.surface(4);
      if(previous)for(let j=0;j<row.length-1;j++)m.quad(local(previous[j]),local(previous[j+1]),local(row[j+1]),local(row[j]),[0x776540,0x80944b,0x527c45,0x3d6941][j],.94+.055*wave(i+j));
      previous=row;
    }
  }
  for(let sec=0;sec<12;sec++)for(const side of [-1,1]){
    for(let j=0;j<2;j++){
      const hero=j===0&&sec%3===0;
      const s=b.at(sec,.10+j*.47+(side>0?.055:0));
      const height=hero?42:25+6*Math.sin(sec*3+j*2.7);
      const canopy=height*.62,offset=core.widthAt(s)*.5+canopy+4.5;
      const site=b.place(s,side*offset,canopy,hero?'Buttressed ceiba':'Riverbank tree',{landmark:hero});
      // This slot is inside the solid sidewall of the Orchid mountain.
      // Reserve the parcel so neighbouring trees keep their authored spacing.
      if(!site||(sec===9&&side===-1&&j===1))continue;
      const base=sec===7||sec===8?floor:heightAt(s,offset)-.9;
      const m=b.model(site.x,base,site.z,sec+j*2.7);
      if(base>floor+1)m.loft(0,0,[[floor-base,canopy*.74,canopy*.72,0x54633e],[.08,canopy*.46,canopy*.43,0x87924a]],6,sec);
      ceiba(m,height,sec*1.9+j,hero);
      if(hero){fern(m,3.3,.1,3.6,5,sec);fern(m,-3.8,.1,2.3,4.2,sec+1);}
    }
    for(let j=0;j<3;j++){
      const s=b.at(sec,.09+j*.32+(side>0?.09:0)),off=80+18*Math.sin(j);
      const site=b.place(s,side*off,25,'Forest canopy');
      if(!site)continue;
      const m=b.model(site.x,floor,site.z,sec);
      const base=site.deck-floor+11;
      m.surface(1);
      m.loft(0,0,[[0,2.9,2.7,bark[1]],[base,1.1,1.1,bark[0]]],5);
      for(let k=0;k<3;k++){
        const a=TAU*k/3;
        m.bar([0,base*.57,0],[11*Math.cos(a),base-1,10*Math.sin(a)],1.0,bark[1],3);
        crown(m,13*Math.cos(a),base+4*Math.sin(sec+k),11*Math.sin(a),12,5.6,(sec+j)*.6+k,'grove');
      }
    }
  }
  addThickets(b,core);
  addRainforestFoliage(b.group,b.canopy);
  addOrchidTunnel(b.group,core);
  return b.finish();
}
