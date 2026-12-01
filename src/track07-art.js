import { harborOcean } from './harbor-ocean.js';
import {addHarborDetails} from './harbor-details.js';
import {lighthouse,keeperCottage,lock,sailboat} from './harbor-architecture.js';
import {island,headlands} from './harbor-shores.js';
import {harborMaterial} from './harbor-material.js';
import { scenery } from './stage-scenery.js';
import { stageHorizon } from './stage-horizon.js';

const cream=0xffefd0,timber=0x865638,darkwood=0x513c31;
const sea=-5.98;
function palm(m,x,y,z,h,angle){
  m.surface(3);
  const dx=Math.cos(angle)*h*.22,dz=Math.sin(angle)*h*.22;
  m.loft(x,z,[[y,h*.047,h*.047,0x765641],[y+h*.38,h*.034,h*.034,0xb38c59,dx*.14,dz*.14],
    [y+h*.67,h*.027,h*.027,0x7f633f,dx*.48,dz*.48],[y+h,h*.026,h*.026,0xaa8751,dx,dz]],5);
  const [wx,wy,wz]=m.localToWorld([x+dx,y+h,z+dz]);
  m.foliage.push({x:wx,y:wy,z:wz,height:h*m.scale,angle:angle-m.yaw});
}
function buoy(m,color){
  m.surface(2);
  m.loft(0,0,[[-.4,1.5,1.5,color],[.8,2.55,2.55,color],[2.5,2.2,2.2,color],[3,1.2,1.2,color]],8);
  for(const side of [-1,1]){
    m.bar([side*1.25,2.8,.55],[0,6.6,.55],.22,color);
    m.bar([side*1.25,2.8,-.55],[0,6.6,-.55],.22,color);
    m.bar([side*1,3.1,.6],[-side*.5,5.4,.6],.15,color);
  }
  m.loft(0,0,[[6.5,.7,.7,color],[6.82,.79,.79,cream],[7.12,.67,.67,cream],[7.48,.78,.78,darkwood],[7.7,.58,.58,color],[8.25,.15,.15,color]],6);
}
function pier(m){
  m.surface(3);
  m.box(0,6.5,0,34,1.25,4.3,timber);
  for(let i=-2;i<=2;i++)for(const z of [-1.68,1.68]){
    m.box(i*7,3.7,z,.68,9,.68,darkwood);
    if(i<2)m.bar([i*7,1,z],[(i+1)*7,6.05,z],.25,timber);
  }
}
// A single cross-section runs from under the causeway down to wet sand and
// white surf. The varying outer edge forms headlands, lagoons and shallow spits.
function beach(core,b,first,last,side,seed){
  const start=b.at(...first),end=b.at(...last),steps=Math.ceil((end-start)/16);
  const rings=[], paints=[0xddbb81,0xb7a15e,0x9eac5c,0xbab76d,0xe6c68a,0xf3d499,0xf8e1b9,0xecfaf0,0xa7e8cd];
  for(let j=0;j<=steps;j++){
    const u=j/steps,s=start+(end-start)*u,f={};core.evalFrame(s,f);
    const taper=Math.min(1,Math.sin(Math.PI*u)*5.8);
    const swale=Math.sin(s*.023+seed)*.5+Math.sin(s*.046)*.27+Math.sin(s*.009)*.38;
    const width=(61+swale*24)*taper+1.7;
    const edge=f.width*.5, deck=f.centerY-3.4;
    const ridge=deck*(.83+.08*Math.sin(s*.081));
    const levels=[[edge-5,deck],[edge+1,deck-.4],[edge+width*.15,ridge],
      [edge+width*.26,ridge-.43],[edge+width*.42,ridge-1.9],[edge+width*.63,sea+(ridge-sea)*.39],
      [edge+width*.83,sea+1.07],[edge+width,sea+.12],[edge+width+1.2,sea+.055],[edge+width+4.2,sea+.035]];
    const row=levels.map(([off,y])=>[f.centerX+side*off*f.rightX,sea+(y-sea)*taper,f.centerZ+side*off*f.rightZ]);
    if(j){
      const m=b.model(f.centerX,0,f.centerZ);
      const local=v=>[v[0]-f.centerX,v[1],v[2]-f.centerZ];
      const prev=rings.at(-1);
      for(let k=0;k<row.length-1;k++){
        m.surface(k>4?5:4);
        const brightness=(k<4?.91:.99)+.05*Math.sin(j*1.27+k*1.59);
        m.quad(local(prev[k]),local(prev[k+1]),local(row[k+1]),local(row[k]),paints[k],brightness);
      }
    }
    rings.push(row);
    if(taper<.7)continue;
    // Individual trunks, rocks and their canopy envelopes still pass the same
    // whole-course clearance test as the large scenery.
    if(j%6===3){
      const off=side*(edge+width*.24), site=b.place(s,off,6.4,'Beach palm');
      if(site&&Math.hypot(site.x-row[3][0],site.z-row[3][2])<5){
        const m=b.model(site.x,row[3][1]-.9,site.z,j*.87);
        palm(m,0,0,0,9+3*Math.sin(j),seed+j);
        if(j%12===3)palm(m,2.7,-.3,2.3,7.1,j*.6);
      }
    }
    if(j%3===1){
      const p=row[2], m=b.model(p[0],p[1]-.42,p[2],s*.074);
      const w=1.6+1.2*(.5+.5*Math.sin(j*3.22)),h=w*.97;
      m.loft(0,0,[[0,w,w*.72,0x9c8d76],[h*.59,w*.92,w*.74,0xb5a38a,w*.13],[h,w*.43,w*.37,0xc6b69b,w*.3]],6,.32);
    }
  }
}
export function buildTrackArt(core){
  const b=scenery(core,'Breakwater Sound scenery',harborMaterial());
  const navAnchors=[];
  b.group.add(harborOcean(sea),stageHorizon('coast-horizon'));
  function draw(sector,u,offset,radius,name,build,opts={}) {
    const site=b.place(b.at(sector,u),offset,radius,name,{landmark:!!opts.hero});
    if(!site)return;
    let yaw=site.yaw+(opts.turn||0);
    if(opts.faceApproach){
      const approach={};core.evalFrame(site.s-70,approach);
      yaw=Math.atan2(approach.centerX-site.x,approach.centerZ-site.z);
    }
    const scale=opts.scale||1;
    const anchor={kind:opts.kind,x:site.x,y:sea+.02,z:site.z,yaw,scale,color:opts.color};
    if(opts.move){
      anchor.object=b.standalone(name,m=>build(m,site));
      anchor.object.position.set(anchor.x,anchor.y,anchor.z);anchor.object.rotation.y=yaw;anchor.object.scale.setScalar(scale);
      b.group.add(anchor.object);
    }else build(b.model(anchor.x,anchor.y,anchor.z,yaw,scale),site);
    if(opts.kind)navAnchors.push(anchor);
  }
  for(const [sector,u,offset,scale] of [[0,.36,-70,1.35],[3,.47,82,1.7],[9,.66,-70,.98]]){
    draw(sector,u,offset,34*scale,'Striped lighthouse',(m)=>{island(m,32,28,11,sector+1);
      m.surface(4);
      for(let k=0;k<9;k++){
        const angle=.22+k*.61,r=21+3*Math.sin(k*2.05+sector),w=2.2+1.4*Math.cos(k*.89);
        m.loft(Math.sin(angle)*r,Math.cos(angle)*r,[[.1,w*1.36,w,0x9c9983],[2.4,w*1.20,w*.89,0xb3a389,.3],[3.64+.5*Math.sin(k),w*.64,w*.50,0xc7b599,.71]],6,k*.41);
      }
      lighthouse(m,11);if(sector===0)keeperCottage(m,11);palm(m,11,8,-7,16,.65);palm(m,-11,8,5,12,2.3);},{hero:true,scale,faceApproach:true,kind:'lighthouse'});
  }
  for(const [i,u,side,scale] of [[0,.47,68,1.24],[7,.46,-62,1.4],[10,.72,-74,1]]){
    draw(i,u,side,25*scale,'Lock winch and gates',(m)=>lock(m,.15),{hero:true,scale,turn:2.85});
  }
  for (const [first,last,side,seed] of [[[11,.69],[11,.99],-1,2],[[0,.001],[1,.39],-1,4],[[1,.62],[2,.67],1,6],[[7,.10],[8,.19],-1,7],[[9,.17],[10,.60],1,9]]) beach(core,b,first,last,side,seed);
  for(let i=0;i<12;i++){
    for(let j=0;j<3;j++){
      const side=(i+j)%2?1:-1,scale=.75+((j+i)%4)*.14;
      draw(i,.08+.32*j,side*(57+(j%3)*17),28*scale,'Palm cay',m=>{
        const h=7+(i%4)*1.8;island(m,26,22,h,1+i*3+j);
        palm(m,-4,h-.3,0,14+i%4,(i+j)*1.61);
        palm(m,5,h-.6,3,10+j,(i-j)*.8);
      },{scale,turn:i*.73+j});
    }
    draw(i,.29,(i%2?1:-1)*99,16,'Sailboat',sailboat,{hero:i===0,scale:1.45,turn:i*.7,kind:'boat',move:i%2===0});
    draw(i,.56,(i%2?1:-1)*54,20,'Timber pier',pier,{turn:.42});
    for(let j=0;j<2;j++)draw(i,.23+j*.28,(j%2?1:-1)*(33+j*5),4.5,'Channel buoy',m=>buoy(m,j%2?0x36975c:0xd84232),{scale:1.2,kind:'buoy',color:j%2?0x36975c:0xd84232,move:(i+j)%2===0});
  }
  headlands(b,sea);
  b.group.userData.palmCount=b.foliage.length;
  addHarborDetails(b.group,b.foliage,navAnchors);
  return b.finish();
}
