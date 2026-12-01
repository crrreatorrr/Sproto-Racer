import {scenery} from './stage-scenery.js';
import {stageHorizon} from './stage-horizon.js';
import {wondersMaterial} from './wonders-material.js';
import {gardenFountains,addWondersMotion} from './wonders-motion.js';
import {addRainforestFoliage} from './rainforest-foliage.js';
import {addPalmCrowns} from './harbor-details.js';
import {wonderZone} from './wonders-road.js';
import {petraTreasury,tajMahal,mutianyuWall} from './wonders-asia.js';
import {machuPicchu,chichenItza,christRedeemer} from './wonders-americas.js';

const tau=Math.PI*2, floor=-6.29;
const grass=[0x909855,0xbb7960,0x799052,0x75875f,0x82924f,0x819256,0x78954d];
const stone=[0xd2b28e,0xb16e5e,0xbe8770,0x767c73,0x878877,0xc5b893,0x8a8e76];
const sand=[0xe6c8a3,0xd99c81,0xe2c092,0xa59e84,0xb19c77,0xe2d0a7,0xe3cc98];

function colosseum(m){
  const bays=32, shade=[0xcd9b6d,0xdcaf7d,0xbd8b61,0xd9a773],cornice=0xf3d2a2;
  const pos=(t,y,d=0)=>[(44+d)*Math.cos(t*tau/bays),y,(34+d)*Math.sin(t*tau/bays)];
  const band=(i,y,h,d,c)=>{
    m.quad(pos(i,y,d),pos(i+1,y,d),pos(i+1,y+h,d),pos(i,y+h,d),c);
    m.quad(pos(i,y+h,d),pos(i+1,y+h,d),pos(i+1,y+h,-2),pos(i,y+h,-2),cornice);
  };
  function facing(i,l,r,lo,hi,depth,col){
    m.quad(pos(i+l,lo,depth),pos(i+r,lo,depth),pos(i+r,hi,depth),pos(i+l,hi,depth),col);
  }
  function cap(i,t,width,y,d,col){
    // Squared plinth and abacus over each curved engaged shaft.
    facing(i,t-width,t+width,y,y+.32,d,col);
    m.quad(pos(i+t-width,y+.32,d),pos(i+t+width,y+.32,d),pos(i+t+width,y+.32,-.12),pos(i+t-width,y+.32,-.12),cornice);
  }
  for(let i=0;i<bays;i++){
    // The north outer wall survives above the open surviving rings.
    const tiers=(i>=3&&i<19)?3:2;
    band(i,0,1.1,1.4,cornice);
    for(let j=0;j<tiers;j++){
      const bottom=1.1+j*6.8,spring=bottom+3.25,top=bottom+6.02,rx=.32,ry=2.12;
      const col=shade[(i+2*j)%4],pt=(t,y,d=0)=>pos(i+t,y,d);
      m.quad(pt(0,bottom),pt(.5-rx,bottom),pt(.5-rx,top),pt(0,top),col);
      m.quad(pt(.5+rx,bottom),pt(1,bottom),pt(1,top),pt(.5+rx,top),col);
      for(const sign of [-1,1]){
        const t=.5+sign*rx;
        m.quad(pt(t,bottom),pt(t,bottom,-2.6),pt(t,spring,-2.6),pt(t,spring),0x8a6652);
      }
      for(let k=0;k<6;k++){
        const arc=(a,r,d=0)=>pt(.5+(rx+r*.035)*Math.cos(a),spring+(ry+r*.32)*Math.sin(a),d);
        const a=Math.PI*k/6,b=Math.PI*(k+1)/6;
        m.quad(arc(a,1),arc(b,1),pt(.5+rx*1.11*Math.cos(b),top),pt(.5+rx*1.11*Math.cos(a),top),col);
        m.quad(arc(a,0,.09),arc(b,0,.09),arc(b,1,.09),arc(a,1,.09),k%3===1?cornice:shade[(i+j+k)%4]);
        m.quad(arc(a,0),arc(b,0),arc(b,0,-2.6),arc(a,0,-2.6),0xa17e61);
      }
      m.bar(pt(.04,bottom,.3),pt(.04,top,.3),.35,cornice,5);
      cap(i,.04,.066,bottom,.69,0xd1ae86);cap(i,.04,j===0?.077:.094,top-.33,.75,cornice);
      // The keystone projects into the ring of voussoirs above the opening.
      m.quad(pt(.468,spring+ry-.08,.24),pt(.534,spring+ry-.08,.24),pt(.559,spring+ry+.56,.39),pt(.446,spring+ry+.56,.39),0xe3c09a);
      if(j<2 && i%2===0){
        // Inner passageway set back from the exterior arches. The recess is
        // visible from the approach and under the stepped surviving outer wall.
        m.quad(pt(.13,bottom,-2.65),pt(.14,bottom,-5.68),pt(.14,spring+.47,-5.68),pt(.13,spring,-2.65),0x9e7b61);
        m.quad(pt(.87,bottom,-5.68),pt(.88,bottom,-2.65),pt(.88,spring,-2.65),pt(.87,spring+.47,-5.68),0x987358);
        m.quad(pt(.13,spring,-2.65),pt(.88,spring,-2.65),pt(.87,spring+.47,-5.68),pt(.14,spring+.47,-5.68),0xaa876d);
      }
      band(i,top,.64,1,cornice);
    }
    if(tiers===3){
      const y=1.1+tiers*6.8-.14;
      const top=(i===3||i===18)?2.0:(i===4||i===17)?4.2:7.2;
      if(i%2===0&&top>3.9){
        const lo=y+.62,hi=y+3.83;
        facing(i,0,.32,y,y+top,.25,shade[i%4]);facing(i,.70,1,y,y+top,.25,shade[i%4]);
        facing(i,.32,.70,y,lo,.25,shade[i%4]);facing(i,.32,.70,hi,y+top,.25,shade[i%4]);
        for(const t of [.32,.70])m.quad(pos(i+t,lo,.25),pos(i+t,lo,-1.5),pos(i+t,hi,-1.5),pos(i+t,hi,.25),0x99785f);
        m.quad(pos(i+.32,lo,.25),pos(i+.7,lo,.25),pos(i+.7,lo,-1.5),pos(i+.32,lo,-1.5),0xd4ba96);
        facing(i,.28,.74,hi,hi+.40,.56,cornice);
      }else band(i,y,top,.25,shade[i%4]);
      for(const t of [.16,.82])cap(i,t,.045,y+top-.94,.89,0xcda67e);
      band(i,y+top,.52,1.15,cornice);
    }
    // Low radial stairways interrupt the cavea at regular vomitoria.
    if(i%5===0)for(let k=0;k<5;k++){
      const radial=-6-k*2.08,yy=8.22-k*1.1;
      m.quad(pos(i+.28,yy,radial),pos(i+.51,yy,radial),pos(i+.51,yy,radial-2.05),pos(i+.28,yy,radial-2.05),0xcbb59d);
    }
    // Concentric seating leaves dark negative space behind the arcades.
    for(let step=0;step<4;step++){
      const d=-6-step*2.9,h=8.1-step*1.62;
      m.quad(pos(i,h,d),pos(i+1,h,d),pos(i+1,h,d-2.9),pos(i,h,d-2.9),shade[step]);
      m.quad(pos(i,h,d-2.9),pos(i+1,h,d-2.9),pos(i+1,h-1.62,d-2.9),pos(i,h-1.62,d-2.9),0x92785f);
    }
  }
}
function crown(m,x,y,z,r,h,seed){
  const [wx,wy,wz]=m.localToWorld([x,y,z]);
  m.canopy.push({x:wx,y:wy,z:wz,radius:r*m.scale,height:h*m.scale,seed,kind:'grove'});
}
function cypress(m,x,y,z,h){
  m.bar([x,y,z],[x,y+h*.79,z],h*.044,0x76624d,4);
  crown(m,x,y+h*.61,z,h*.15,h*.58,h+x*.93+z);
  crown(m,x,y+h*.84,z,h*.095,h*.26,h-z*.57);
}
function tree(m,x,y,z,h,scale=1){
  const r=h*.41*scale;
  m.bar([x,y,z],[x+.55,y+h*.82,z],h*.052,0x755b44,5);
  for(let i=0;i<3;i++){
    const a=i*tau/3+.38,dx=Math.cos(a)*r*.51,dz=Math.sin(a)*r*.51;
    m.bar([x,y+h*.43,z],[x+dx,y+h*.84,z+dz],h*.035,0x735f46,3);
    crown(m,x+dx,y+h*.89,z+dz,r*.80,h*.20,a+h);
  }
}
function palm(m,x,y,z,h){
  m.loft(x,z,[[y,.66,.63,0x8a6547],[y+h*.52,.46,.44,0xae8a5b,.85],[y+h,.40,.41,0x977447,2.2]],5);
  const [wx,wy,wz]=m.localToWorld([x+2.2,y+h,z]);
  m.foliage.push({x:wx,y:wy,z:wz,height:h*m.scale,angle:x*.82-m.yaw});
}
function house(m,x,y,z,w,d){
  const h=w*.75;
  m.box(x,y+h*.5,z,w,h,d,0xe5cfaa);
  function opening(cx,base,ww,hh,paint){
    const zz=z+d*.5+.035;
    m.quad([cx-ww/2,base,zz],[cx+ww/2,base,zz],[cx+ww/2,base+hh,zz],[cx-ww/2,base+hh,zz],paint);
  }
  for(const pos of [-.30,.3])opening(x+w*pos,y+h*.51,w*.13,h*.28,0x59594d);
  opening(x,y,w*.16,h*.56,0x7e6550);
  const p=(a,b,c)=>[x+a*w,y+h+b*w,z+c*d];
  m.quad(p(-.56,0,-.54),p(0,.32,-.54),p(0,.32,.54),p(-.56,0,.54),0xb75b3e);
  m.quad(p(0,.32,-.54),p(.56,0,-.54),p(.56,0,.54),p(0,.32,.54),0xc57148);
  for(const a of [-.51,.51])m.tri(p(-.50,0,a),p(.50,0,a),p(0,.32,a),0xe6d3ae);
}
function ridge(m,zone,w,d,h,seed){
  const c=stone[zone],g=grass[zone],dry=zone===1;
  m.loft(0,0,[[0,w,d,dry?0xa75f4c:c],[h*.33,w*.98,d*.84,dry?0xc17d61:g],
    [h*.49,w*.89,d*.79,dry?0xad6957:c,w*.06],[h*.77,w*.63,d*.61,dry?0xd08b6e:g,-w*.03],
    [h,w*.24,d*.29,dry?0xe2a17a:0x9caa75,w*.08]],8,seed);
}
function terrain(b,core){
  const gap=51,n=Math.ceil(core.length/gap);
  for(const side of [-1,1]){
    let prev;
    for(let i=0;i<=n;i++){
      const s=Math.min(core.length-.001,i*core.length/n),f={};core.evalFrame(s,f);
      const region=wonderZone[f.index],w=f.width*.5,bank=f.centerY-4.7;
      const span=76+21*Math.sin(s*.021+side),water=region===6&&side===1;
      const row=[[w-2,bank],[w+2,bank+.23],[w+span*.43,water?floor+1:floor+(bank-floor)*(.58+.085*Math.sin(s*.035+side))],[w+span,water?floor+.6:floor+(bank-floor)*(.16+.064*Math.cos(s*.026-side))],[w+span*1.65,floor+.11]].map(([off,h])=>[f.centerX+side*off*f.rightX,h,f.centerZ+side*off*f.rightZ]);
      const m=b.model(f.centerX,0,f.centerZ),local=p=>[p[0]-f.centerX,p[1],p[2]-f.centerZ];
      m.surface(region+1);
      if(prev)for(let k=0;k<4;k++)m.quad(local(prev[k]),local(prev[k+1]),local(row[k+1]),local(row[k]),[stone[region],grass[region],water?0x60afad:grass[region],water?0x4c9aa2:grass[region]][k],.98+.03*Math.sin(i));
      if(region===1&&prev){
        const A=local(prev[1]),C=local(row[1]),strip=p=>[p[0]+side*1.08*f.rightX,p[1]+.30,p[2]+side*1.08*f.rightZ];
        m.quad([A[0],A[1]+.30,A[2]],strip(A),strip(C),[C[0],C[1]+.30,C[2]],0x68a8a8);
      }
      prev=row;
    }
  }
}
// The watercourse runs down the outer side of Garden Axis. Its contrasting
// marble lip makes the garden readable even before the Taj comes into view.
function gardenCanal(b,core){
  const start=b.at(4,.08),end=b.at(4,.78),count=Math.ceil((end-start)/16);
  let previous;
  const fountains=[];
  for(let i=0;i<=count;i++){
    const s=start+(end-start)*i/count,f={};core.evalFrame(s,f);
    const x=f.width/2+3.6,y=f.centerY-2.52;
    const row=[[0,y+.33],[.88,y+.33],[1.02,y],[6.7,y],[6.84,y+.33],[7.64,y+.33]].map(([dx,h])=>[f.centerX+f.rightX*(x+dx),h,f.centerZ+f.rightZ*(x+dx)]);
    const m=b.model(f.centerX,0,f.centerZ),loc=p=>[p[0]-f.centerX,p[1],p[2]-f.centerZ];m.surface(3);
    if(previous)for(let k=0;k<5;k++)m.quad(loc(previous[k]),loc(previous[k+1]),loc(row[k+1]),loc(row[k]),k===2?0x719ca1:k===1||k===3?0xb0ad94:0xf1e3c4);
    if(i%5===2){
      const lip=x+3.86,wx=f.centerX+f.rightX*lip,wz=f.centerZ+f.rightZ*lip;
      m.loft(wx-f.centerX,wz-f.centerZ,[[y,1.07,1.07,0xc0a57b],[y+.18,.97,.97,0xe7d4b1],
        [y+.29,.38,.38,0xa18050],[y+.63,.24,.24,0xc5a16f]],8);
      fountains.push([wx,y+.63,wz]);
    }
    previous=row;
  }
  b.group.add(gardenFountains(fountains));
}
const names=['Colosseum','Petra Treasury','Taj Mahal','Great Wall at Mutianyu','Machu Picchu','Chichén Itzá','Christ the Redeemer'];
const models=[colosseum,petraTreasury,tajMahal,mutianyuWall,machuPicchu,chichenItza,christRedeemer];
export function buildTrackArt(core){
  const b=scenery(core,'Seven Wonders Rally scenery',wondersMaterial());
  b.group.add(stageHorizon('wonders-horizon',core));
  terrain(b,core);
  gardenCanal(b,core);
  const heroes=[];
  // A museum-scale landmark on each racing approach. Point facades at the
  // driver's approach, including the elevated flight at Mutianyu and Cusco.
  const sites=[[0,.80,-1,1.46,14],[2,.28,-1,1.28,18],[4,.86,1,1.45,14],
    [6,.64,-1,1.80,17],[7,.60,-1,1.43,16],[9,.80,1,1.45,15],[10,.80,-1,1.55,23]];
  for(let i=0;i<sites.length;i++){
    const [sec,u,side,scale,aim]=sites[i],s=b.at(sec,u),site=b.place(s,side*(23+49*scale),49*scale,names[i],{landmark:true});
    if(!site)throw new Error('No clear parcel for '+names[i]);
    const approach={};core.evalFrame(s-150,approach);
    const yaw=Math.atan2(approach.centerX-site.x,approach.centerZ-site.z);
    const base=Math.max(floor,site.deck-(i===3?10:8));
    const m=b.model(site.x,base,site.z,yaw,scale);m.surface(i+1);
    monumentFooting(m,core,base,scale,i);
    models[i](m);heroes.push({x:site.x,z:site.z,range:49*scale,s,side});
  }
  // Keep trees, nearby buildings and terrain out of the sightline from the
  // approach to each landmark, including the two alternate-lane approaches.
  function decor(sec,u,side,off,radius,build){
    const s=b.at(sec,u),f={};core.evalFrame(s,f);
    if(heroes.some(h=>h.side===side && s>h.s-172 && s<h.s+47))return;
    const site=b.place(s,side*off,radius,'Regional scenery');
    if(!site)return;
    const region=wonderZone[sec],base=Math.max(floor,site.deck-4.8);
    const m=b.model(site.x,base,site.z,site.yaw+.22*Math.sin(sec+u));m.surface(region+1);
    if(base>floor+.1)m.loft(0,0,[[(floor-base),radius,radius*.95,grass[region]],[.04,radius*.70,radius*.66,grass[region]]],5,u*4);
    build(m,region);
  }
  for(let i=0;i<12;i++){
    const region=wonderZone[i];
    for(const side of [-1,1]){
      for(let j=0;j<3;j++){
        const u=.13+j*.31+(side>0?.065:0),sign=Math.sin(i+j)*.22;
        if(region===0)decor(i,u,side,41,12,m=>{
          tree(m,0,0,0,15,1.4);cypress(m,6,0,2,9);
          if(j!==1)return;
          // Fallen marble drums and a surviving fluted colonnade beside the arena.
          for(const x of [-7,-3.9]){
            m.box(x,.36,5.6,2.25,.72,2.18,0xbfaa87);
            m.loft(x,5.6,[[.70,.82,.82,0xe3c79f],[1.02,.74,.74,0xd0b896],[4.04+(x< -5?.60:0),.54,.54,0xe6d3ae]],8,.18);
          }
        });
        if(region===1)decor(i,u,side,48,22,m=>{
          ridge(m,1,19.5,17,27+11*Math.sin(u*5+i),u*9);
          if(j!==1)return;
          for(const x of [-4.3,4.3])m.bar([x,0,14],[x,4.9,14],.14,0x81644c,4);
          m.quad([-4.5,4.85,14],[4.5,4.85,14],[4.5,6.3,9.2],[-4.5,6.3,9.2],0xa96952);
          m.quad([-4.5,4.85,14],[4.5,4.85,14],[4.5,4.35,14.19],[-4.5,4.35,14.19],0xe5c096);
        });
        if(region===2)decor(i,u,side,43,14,m=>{
          m.box(0,.20,0,23,.46,8,0xe8d6b7);m.box(0,.45,0,21,.14,6.4,0x68a8ae);
          cypress(m,-8,0,5.3,12);cypress(m,0,0,5.3,13);cypress(m,8,0,5.3,12);
        });
        if(region===3)decor(i,u,side,59,19,m=>{
          m.box(0,2.6,0,34,5.2,5,0x978d77);m.box(0,5.45,0,34.5,.54,5.5,0xc0ac8f);
          for(let k=-3;k<=3;k++)m.box(k*4.6,6.42,1.92,2.10,1.47,1.30,0x978b75);
          tree(m,-4,0,-7,9);
        });
        if(region===4)decor(i,u,side,53,18,m=>{
          house(m,-9,0,-4,7.2,8);house(m,0,0,-5,8.2,7);house(m,8,.08,-3,6.6,7.7);
          house(m,-5,0,5,7.1,6.6);house(m,4.8,0,6,8.1,6.6);
        });
        if(region===5)decor(i,u,side,49,17,m=>{
          m.box(0,.42,0,26,.84,6.5,0xc2b292);
          for(let k=-2;k<=2;k++)m.loft(k*5.2,0,[[.8,1.25,1.25,0xb4a893],[1.47,.96,.96,0xcbbb99],[6,.96,.96,0xb4a58a],[6.55,1.38,1.38,0xe0d0ab]],5,.2);
          m.box(0,7,0,25.9,1.1,3.4,0xc7b595);tree(m,-8,0,-6,8);
        });
        if(region===6)decor(i,u,side,40,11,m=>{palm(m,-3,0,0,14+3*sign);palm(m,4,0,3,11);});
      }
      if(region===6)decor(i,.74,side,121,38,m=>{
        for(let j=0;j<9;j++){
          const x=(j%3-1)*11,z=(Math.floor(j/3)-1)*10,h=11+(j*7+i)%18;
          m.box(x,h*.5,z,7.8,h,6.8,j%3?0xd7d8c7:0xe5c7a4);
          for(let k=3;k<h;k+=5){
            m.quad([x-3.7,k-.34,z+3.406],[x+3.7,k-.34,z+3.406],[x+3.7,k+.36,z+3.406],[x-3.7,k+.36,z+3.406],0x839da4);
            m.quad([x+3.91,k-.34,z-3.25],[x+3.91,k-.34,z+3.25],[x+3.91,k+.36,z+3.25],[x+3.91,k+.36,z-3.25],0x718b94);
          }
        }
      });
      if(region===1)decor(i,.51,side,145,57,m=>ridge(m,region,52,43,33.7,i*.92+side));
    }
  }
  // The bay opens out below Corcovado; pale sand shallows and distant dark
  // green islands make it distinct from the adjoining Yucatán lowlands.
  const rf={};core.evalFrame(b.at(11,.47),rf);
  const sea=b.model(rf.centerX+rf.rightX*310,floor+.19,rf.centerZ+rf.rightZ*310);
  sea.surface(7);
  sea.loft(0,0,[[0,440,390,0xe4cf9e],[.05,410,362,0x7cc7bf],[.09,372,327,0x57a3ab],[.13,302,275,0x498fa6]],14,.31);
  for(let k=0;k<5;k++){
    const sx=rf.centerX+rf.rightX*(335+k*46)+rf.forwardX*(65-k*46);
    const sz=rf.centerZ+rf.rightZ*(335+k*46)+rf.forwardZ*(65-k*46);
    if(core.nodes.some((n,i)=>i%2===0&&Math.hypot(n.p.x-sx,n.p.z-sz)<59))continue;
    const isle=b.model(sx,floor+.32,sz,.9*k);
    isle.surface(7);
    isle.loft(0,0,[[0,37,23,0xe6cd99],[2,34,21,0x6e985e],[16,25,15,0x78938b],
      [27+12*Math.sin(k),10,8,0x86a47b]],7,k);
  }
  regionalBackdrop(b,core,heroes);
  addRainforestFoliage(b.group,b.canopy);
  addPalmCrowns(b.group,b.foliage);
  const art=b.finish();
  addWondersMotion(art,core);
  for(const [i,l] of art.userData.landmarks.entries()){
    const [, , ,scale,aim]=sites[i];
    l.targetY=Math.max(floor,l.y-(i===3?10:8))+aim*scale;
  }
  return art;
}

// The low, irregular piedmont widens only where the surrounding route permits.
// This avoids the vertical, freestanding display plinths of a flat extruded base.
function monumentFooting(m,core,base,scale,region){
  const N=19,depth=(floor-base)/scale,rows=[];
  for(let j=0;j<N;j++){
    const a=j*tau/N+.12,c=Math.cos(a),d=Math.sin(a);
    let extent=46;
    for(let r=51;r<122;r+=5){
      const [x,,z]=m.localToWorld([r*c,depth,r*d]);
      if(core.nodes.some(n=>Math.hypot(x-n.p.x,z-n.p.z)<34+scale*5))break;
      extent=r;
    }
    const extra=Math.max(0,extent-46),r=46+extra*(.79+.19*Math.sin(a*3.14+region));
    const ridge=(.34+.10*Math.cos(a*3+.5*region))*depth;
    rows.push([[c*r,depth,d*r],[c*(46+.66*(r-46)),depth*.63,d*(43+.69*(r-43))],
      [c*(46+.28*(r-46)),ridge,d*(43+.31*(r-43))],[c*45.6,-.52,d*42.3],[c*44.8,.05,d*41.9]]);
  }
  for(let j=0;j<N;j++){
    const q=rows[j],next=rows[(j+1)%N];
    for(let k=0;k<q.length-1;k++)m.quad(q[k],next[k],next[k+1],q[k+1],k===0?grass[region]:k===1?stone[region]:grass[region],.96+.05*Math.sin(j*1.52+k));
    m.tri(q.at(-1),next.at(-1),[0,.05,0],region===1?sand[region]:grass[region]);
  }
}
// Compact tree groups provide real parallax and preserve open vistas between
// districts; the regional photographic panorama supplies the distant landforms.
function regionalBackdrop(b,core,heroes){
  const route=[];
  for(let s=0;s<core.length;s+=8){const f={};core.evalFrame(s,f);route.push([f.centerX,f.centerZ]);}
  const clear=(x,z,r)=>!route.some(([a,c])=>Math.hypot(x-a,z-c)<r+27)&&!heroes.some(h=>Math.hypot(x-h.x,z-h.z)<r+h.range+2);
  // Each whole canyon section has a closed base and two end faces. Taper at
  // the Treasury sightline, with no isolated rock faces suspended over the road.
  for(const side of [-1,1]){
    const a=core.sections[2].start,end=core.sections[3].end,n=Math.ceil((end-a)/19.5),hero=heroes[1];
    let prev;
    const paints=[0xb57864,0xbd7a60,0xc8896d,0xac6a58,0xc98269,0xce9074,0xd5a381,0xaf7560];
    function cap(line){
      if(!line)return;
      const [x,,z]=line[0],m=b.model(x,0,z),loc=p=>[p[0]-x,p[1],p[2]-z];m.surface(2);
      const foot=loc(line.at(-1));
      for(let k=0;k<line.length-2;k++)m.tri(foot,loc(line[k]),loc(line[k+1]),paints[k]);
    }
    for(let j=0;j<=n;j++){
      const s=a+(end-a)*j/n,f={};core.evalFrame(s,f);
      const v=s-hero.s,opening=side===hero.side?Math.max(0,1-Math.abs(v+32)/156):0;
      const taper=Math.min(1,j/4,(n-j)/4);
      const variation=.56*Math.sin(s*.022+side)+.29*Math.sin(s*.057)+.15*Math.cos(s*.009);
      const wallX=f.width*.5+8+7*variation,depth=17+9*(.5+.5*variation);
      const mid=wallX+depth*.52,wx=f.centerX+side*mid*f.rightX,wz=f.centerZ+side*mid*f.rightZ;
      const valid=clear(wx,wz,depth*.57+8);
      // If the conservative envelope is tight, the wider ground can still carry
      // the wall by shifting its entire footprint a little farther out.
      const extra=valid?0:19;
      const xx=wx+side*extra*f.rightX,zz=wz+side*extra*f.rightZ;
      if((!valid&&!clear(xx,zz,depth*.6+8))||opening>.59){cap(prev);prev=null;continue;}
      const ht=(24+19*(1+variation))*taper*(1-Math.min(1,opening*1.58));
      const W=wallX+extra;
      const midY=f.centerY-4;
      const line=[[W,floor],[W+.3,midY+ht*.16],[W+1.2,midY+ht*.39],[W+2.7,midY+ht*.48],[W+2.1,midY+ht*.53],
        [W+5.4,midY+ht*.78],[W+8.8,midY+ht],[W+depth,midY+ht*.79],[W+depth+1,floor]].map(([x,y])=>[f.centerX+side*x*f.rightX,y,f.centerZ+side*x*f.rightZ]);
      const m=b.model(f.centerX,0,f.centerZ),loc=p=>[p[0]-f.centerX,p[1],p[2]-f.centerZ];m.surface(2);
      if(prev)for(let k=0;k<line.length-1;k++)m.quad(loc(prev[k]),loc(prev[k+1]),loc(line[k+1]),loc(line[k]),paints[k],.97+.04*Math.sin(j*1.33+k*.81));
      if(!prev||j===n)cap(line);
      prev=line;
    }
  }
  for(let sec=0;sec<12;sec++){
    const region=wonderZone[sec];
    if(region===1)continue;
    for(const side of [-1,1])for(let j=0;j<3;j++){
      const s=b.at(sec,.07+j*.33+(side>0?.065:0)),hero=heroes[region];
      if(side===hero.side && s>hero.s-170&&s<hero.s+57)continue;
      if(region===6&&side>0)continue;
      const radius=11+(j%2)*3,site=b.place(s,side*(58+(j%2)*19),radius,'District planting');
      // The last inside grove on Watchtower Ridge is buried under the Great Wall footing.
      if(!site||(sec===6&&side===-1&&j===2))continue;
      const base=region===3||region===4?floor:Math.max(floor,site.deck-10.2);
      const m=b.model(site.x,base,site.z,sec*.69+j);m.surface(region+1);
      if(base>floor+1)m.loft(0,0,[[floor-base,radius,radius*.91,grass[region]],[-.25,radius*.57,radius*.55,grass[region]]],5,sec);
      if(region===2){cypress(m,-4,0,1,10);cypress(m,3.7,0,-2,12);continue;}
      if(region===6){palm(m,-2,0,1,12);palm(m,4.2,0,-2,9);continue;}
      const h=region===5?16:region===3?20:13;
      for(let k=0;k<2;k++){
        const x=(k-.5)*6.4,z=3.8*Math.cos(sec+j+k);
        m.bar([x,0,z],[x+.53,h*(k===0?.78:.60),z+.44],h*.052,0x796349,4);
        crown(m,x+.53,h*(k===0?.78:.60),z+.44,h*(region===0?.56:.44),h*.34,sec+j*2.1+k);
      }
    }
  }
  // The Yucatán tract is densely wooded. Groups behind either side of El
  // Castillo mask neighbouring Rio scenery while the front stair stays open.
  const maya=heroes[5],rio=heroes[6],eye={};
  core.evalFrame(maya.s-158,eye);
  // On the inside of the folded circuit the distant Rio hillside and bay
  // project to either side of the pyramid. Plant two opposing woodland
  // strips following those sightlines. The pyramid footprint stays clear.
  function woodland(x,z,h,seed){
    if(!clear(x,z,16))return;
    const m=b.model(x,floor,z,seed*.77);m.surface(6);
    const hill=h*.38;
    m.loft(0,0,[[0,22,19,0x83935d],[hill*.33,18,16,0x7c8e58,1],
      [hill*.74,12,11,0x859765,-1],[hill,5.5,5,0x728857,1]],7,seed);
    const top=h-hill;
    m.bar([0,hill-.7,0],[1.2,hill+top*.91,1.8],1.80,0x756246,5);
    m.bar([.3,hill+top*.39,.4],[-7,hill+top*.81,-3],1.36,0x7a674b,4);
    m.bar([.7,hill+top*.57,1],[6.5,hill+top*.88,5],1.2,0x786448,3);
    crown(m,1.2,hill+top*.88,1.8,18,19.8,seed*.7);
    crown(m,-7,hill+top*.75,-3,12.6,13.5,seed+.52);
    crown(m,6.4,hill+top*.80,5,14.2,15,seed+1.42);
    crown(m,-4,hill+top*.46,2,13,14,seed+2.8);
    crown(m,5,hill*.91,-3,10.4,9.5,seed-4.7);
  }
  const xx=eye.centerX,zz=eye.centerZ;
  const xRio=xx+(rio.x-xx)*.455,zRio=zz+(rio.z-zz)*.455;
  for(let i=-3;i<12;i++){
    const offset=i-5,x=xRio+7*Math.sin(i*1.84),z=zRio+offset*13.6;
    woodland(x,z,91+10*Math.sin(i*1.92)+5*Math.cos(i*.66),i+.14);
  }
  const bay=core.sections[11],f={};core.evalFrame(bay.start+(bay.end-bay.start)*.51,f);
  const hillX=f.centerX+f.rightX*145,hillZ=f.centerZ+f.rightZ*145;
  for(let i=0;i<12;i++){
    const t=.23+i*.023;
    const x=xx+(hillX-xx)*t+(i%3-1)*8;
    const z=zz+(hillZ-zz)*t;
    woodland(x,z,46+53*t+9*Math.sin(i*1.83),i+13.24);
  }
}
