// The three monuments face +Z so a circuit designer can frame their principal
// elevations on the approach. Heights and footprints are in local model metres.
function pediment(m, x, y, z, width, rise, depth, color, rim) {
  const left=[x-width/2,y,z], top=[x,y+rise,z], right=[x+width/2,y,z];
  m.tri(left,top,right,color);
  m.quad(left,top,[x,y+rise,z-depth],[x-width/2,y,z-depth],rim);
  m.quad(right,[x+width/2,y,z-depth],[x,y+rise,z-depth],top,rim);
  m.box(x,y-.3,z-depth/2,width+1,.7,depth+1,rim);
  m.bar(left,top,.38,rim,4);m.bar(top,right,.38,rim,4);
}
function carvedColumn(m,x,base,z,height,radius,stone,edge) {
  const r=radius,y=base,h=height;
  m.box(x,y+.28,z,r*2.9,.56,r*2.8,edge);
  m.loft(x,z,[[y+.5,r*1.24,r*1.24,edge],[y+1.1,r,r,stone],
    [y+h-1.2,r*.83,r*.83,edge],[y+h-.55,r*1.33,r*1.33,stone],[y+h,r*1.3,r*1.3,edge]],8);
  m.box(x,y+h,z,r*3.0,.55,r*2.9,edge);
}
export function petraTreasury(m) {
  const rose=0xc87d63,lit=0xefad84,ledge=0xe49b76,shadow=0x683e3d;
  // Strata continue around the façade, anchoring the portico in the Siq.
  for(const [x,z,rx,rz,h,phase] of [[-27,-5,10,10,43,.3],[27,-7,12,11,47,.7],[-12,-12,22,9,47,.9],[13,-15,20,9,51,.4]]){
    m.loft(x,z,[[0,rx,rz,0xa75f50],[h*.22,rx*1.09,rz*.93,0xcf8060,1.4],
      [h*.43,rx*.95,rz,0xb36a57,-.8],[h*.51,rx*1.02,rz,0xdb9371,1],
      [h*.75,rx*.93,rz*.84,0xc57c61,2.3],[h,rx*.76,rz*.72,0xd79974,1]],7,phase);
  }
  // Remnant channels and fine bedding lines make the Treasury read as a
  // carving in sandstone, from the Siq approach as well as in close-up.
  for(const sign of [-1,1]){
    for(let j=0;j<8;j++){
      const x=sign*(21.5+j%3*1.3), y=3.8+j*4.6;
      m.quad([x,y,4.82],[x+sign*7.3,y+.6,3.59],[x+sign*8.6,y+.94,3.35],[x+sign*.8,y+.33,4.8],
        j%2?0xa5685a:0xd89773);
    }
    m.box(sign*20.1,.31,12.8,1.48,.62,18.2,0xd29874);
    m.box(sign*20.1,.64,12.8,.79,.09,17.9,0x65878a);
  }
  for(let i=0;i<4;i++)m.box(0,.3+i*.53,6-i*.56,43-i*.6,.6,13.6-i*.94,ledge);
  m.box(0,18.3,-2.1,37.6,33.6,5.7,rose);
  m.box(0,7.5,1.0,7.1,11.3,.55,shadow);
  for(const x of [-8.8,8.8])m.box(x,9.3,.93,3.3,8.7,.6,0x9d5d50);
  for(const x of [-16.6,-10.5,-4.1,4.1,10.5,16.6]){
    carvedColumn(m,x,2,4.9,13.9,1.0,lit,ledge);
    // Deeply undercut leaves spread the weight of the Nabataean capitals.
    for(let k=0;k<7;k++){
      const a=k*Math.PI*2/7,dx=Math.cos(a),dz=Math.sin(a);
      const bottom=[x+dx*.72,14.3,4.9+dz*.72],tip=[x+dx*1.28,15.57,4.9+dz*1.28];
      m.quad(bottom,[x+dx*.98-dz*.25,15.03,4.9+dz*.98+dx*.25],tip,[x+dx*.98+dz*.25,15.03,4.9+dz*.98-dx*.25],lit);
    }
  }
  for(const [y,w,h] of [[16,38.1,1.15],[17.05,39.0,.82],[17.72,39.6,.48]])m.box(0,y,3,w,h,6.3,ledge);
  pediment(m,0,18.1,6.0,29,4.4,4.0,rose,lit);
  for(const side of [-1,1]){
    const x=side*13.3;
    m.box(x,26.1,1,9.3,11.1,3.0,rose);
    m.box(x,25.1,2.65,4.8,6.2,.36,0xa56052);
    m.panel([x-2.34,22.07,2.86],[x+2.34,22.07,2.86],[x+2.34,28.13,2.86],[x-2.34,28.13,2.86],rose,8);
    for(const off of [-3.45,3.45])carvedColumn(m,x+off,21.3,4.1,9.4,.7,lit,ledge);
    m.box(x,31.05,3.4,10.6,.9,4.0,lit);
    const outer=[side*19.2,31.7,5.4],inner=[side*8.3,31.7,5.4],peak=[side*8.3,35.8,5.4];
    m.tri(outer,inner,peak,rose);m.bar(outer,peak,.5,lit,4);
    m.loft(side*19.2,1.7,[[31,.73,.73,ledge],[36,.52,.52,lit],[38,.05,.05,lit]],4,Math.PI/4);
  }
  m.loft(0,2.3,[[21.3,5.3,3.7,ledge],[22.1,4.45,3.3,shadow],[31.4,4.45,3.3,ledge],[32.1,5.4,4.2,lit],[33,5.2,4.1,rose],[36.5,.85,.83,lit]],12);
  for(const x of [-3.2,0,3.2])carvedColumn(m,x,22.2,5.6,8.8,.50,lit,ledge);
  m.loft(0,2.2,[[36.2,1.0,1.0,rose],[36.9,.8,.8,ledge],[37.7,1.6,1.6,lit],[39,1.25,1.25,rose],[39.55,.44,.44,lit],[40.25,.16,.16,lit]],10);
}

function pointedArch(m,x,y,z,w,h,paint) {
  const shape=[[-1,0],[1,0],[1,.54],[.89,.69],[.65,.82],[.32,.92],[0,1],[-.32,.92],[-.65,.82],[-.89,.69],[-1,.54]];
  const center=[x,y+h*.4,z];
  for(let i=0;i<shape.length;i++){
    const [a,b]=shape[i],[c,d]=shape[(i+1)%shape.length];
    m.tri(center,[x+a*w/2,y+b*h,z],[x+c*w/2,y+d*h,z],paint);
  }
}
function onion(m,x,z,y,r,h,ivory) {
  const rings=[[0,.60],[.12,.87],[.29,1],[.47,.96],[.65,.75],[.79,.43],[.91,.16],[1,.038]];
  m.loft(x,z,rings.map(([t,v],i)=>[y+t*h,r*v,r*v,i<2?0xe3d5c8:ivory]),r>5?34:14);
  m.loft(x,z,[[y+h-.1,r*.07,r*.07,0x9d8149],[y+h+.9,r*.10,r*.10,0xbd9f59],[y+h+2.6,.07,.07,0x9d8149]],8);
}
export function tajMahal(m) {
  const marble=0xfff1df, shade=0xdfd2c6, detail=0xcab8ac, niche=0x756b71;
  m.box(0,1.4,-3,61,2.8,49,0xab6656);
  m.box(0,3,-3,59,.85,48.2,marble);
  // The river-facing mausoleum stands at the end of the garden axis.
  m.box(0,11,-4,31,15.4,20,shade);
  m.box(0,18.9,-4,32,.75,21,marble);
  for(const s of [-1,1]){
    m.box(s*13.4,11.7,5.7,5.9,16.5,3.4,marble);
    for(const y of [4.1,10.6])pointedArch(m,s*13.4,y,7.43,3.8,4.8,niche);
    m.box(s*8.7,10.5,6.5,4.8,14.2,2.9,marble);
    for(const y of [4.2,10.4])pointedArch(m,s*8.7,y,8.0,3.1,4.6,0xb6a49c);
  }
  m.box(0,12.8,7.3,14.8,18.7,4.4,marble);
  pointedArch(m,0,3.8,9.55,11.9,15.8,detail);
  pointedArch(m,0,4.05,9.61,10.8,14.7,niche);
  pointedArch(m,0,4.15,9.68,5.0,8.5,0x564f58);
  // The carved marble screen sits behind the front frame of the great iwan.
  m.panel([-2.43,4.17,9.71],[2.43,4.17,9.71],[2.43,12.31,9.71],[-2.43,12.31,9.71],marble,9);
  for(const side of [-1,1]){
    m.box(side*7.05,12.5,9.57,.19,17.6,.16,detail);
    m.box(side*6.78,12.5,9.57,.08,17.6,.16,0x79645f);
  }
  m.box(0,22.35,7.25,15.4,.58,5.1,shade);
  m.loft(0,-4,[[18.9,9.1,9.1,shade],[22.8,8.7,8.7,marble],[23.35,9.3,9.3,shade],[24,8.8,8.8,marble]],20);
  onion(m,0,-4,23.65,10.5,14.5,marble);
  for(const x of [-12,12])for(const z of [-11,4.5]){
    m.loft(x,z,[[18.9,2.5,2.5,marble],[21.3,2.3,2.3,niche],[22.6,2.3,2.3,shade]],10);
    onion(m,x,z,22.3,2.9,3.9,marble);
  }
  for(const x of [-27,27])for(const z of [-23.5,18.0]){
    const y=3.5;
    m.loft(x,z,[[y,1.93,1.93,shade],[y+1.25,1.75,1.75,marble],[14.4,1.37,1.37,shade],
      [14.55,1.85,1.85,marble],[15.2,1.82,1.82,shade],[15.45,1.32,1.32,marble],
      [22.8,1.12,1.12,shade],[23.0,1.55,1.55,marble],[23.6,1.52,1.52,shade],
      [23.75,1.08,1.08,marble],[29.4,.97,.97,shade],[29.6,1.65,1.65,marble],[30.25,1.58,1.58,niche],[31.9,1.23,1.23,marble]],10);
    onion(m,x,z,31.8,1.8,2.45,marble);
  }
  m.box(0,.42,33.1,21,.85,21.8,0xb66b5c);
  m.box(0,.88,33.1,6.2,.16,20.7,marble);
  m.box(0,1.0,33.1,5.43,.12,20.0,0x68b4ab);
  for(const x of [-7.5,7.5])for(const z of [24.6,30,35.4,40.8])
    m.loft(x,z,[[.88,.9,.9,0x334f35],[4.1,1.12,1.12,0x56724b],[6.6,.13,.13,0x6e8449]],6);
}

export function mutianyuWall(m){
  // Both parapets follow the same rising ridge. Individual merlons preserve
  // the stepped silhouette above the valley, including between watchtowers.
  const line=[[-39,9,9],[-29,12,7],[-18,16,2],[-7,17,-4],[5,16,-5],[16,20,-10],[27,23,-13],[34,27,-22]];
  const cut=0x7b7c70, stone=0xa6a291, top=0xc7bcaa;
  function station(i,offset,y){
    const p=line[i],q=line[Math.min(i+1,line.length-1)],prev=line[Math.max(0,i-1)];
    const dx=q[0]-prev[0],dz=q[2]-prev[2],l=Math.hypot(dx,dz);
    return [p[0]+offset*dz/l,y,p[2]-offset*dx/l];
  }
  for(let i=0;i<line.length-1;i++){
    const a=line[i],b=line[i+1];
    for(const sign of [-1,1]){
      const s=3*sign,low=(11.7+2*Math.sin(i*.89))*sign;
      m.quad(station(i,low,0),station(i+1,low,0),station(i+1,s,b[1]-3.5),station(i,s,a[1]-3.5),sign<0?0x46724e:0x577c4d);
      m.quad(station(i,s,a[1]-3.5),station(i+1,s,b[1]-3.5),station(i+1,s,b[1]+1),station(i,s,a[1]+1),stone);
      for(const band of [-2.9,-1.65,-.4]){
        const face=s+sign*.055;
        m.quad(station(i,face,a[1]+band),station(i+1,face,b[1]+band),
          station(i+1,face,b[1]+band+.11),station(i,face,a[1]+band+.11),0x736f62);
      }
      m.quad(station(i,s,a[1]+1),station(i+1,s,b[1]+1),station(i+1,s*.82,b[1]+1),station(i,s*.82,a[1]+1),top);
      for(let j=0;j<5;j++){
        const t=(j+.5)/5,pa=station(i,s,a[1]+1.43),pb=station(i+1,s,b[1]+1.43);
        m.box(...pa.map((v,k)=>v+(pb[k]-v)*t),1.25,.95,1.0,cut);
      }
    }
    m.quad(station(i,-2.7,a[1]),station(i+1,-2.7,b[1]),station(i+1,2.7,b[1]),station(i,2.7,a[1]),cut);
  }
  // Grouped trees and rock shoulders tie the winding structure to its ridge.
  for(let i=1;i<line.length-1;i++){
    const [x,y,z]=line[i];
    for(const side of [-1,1]){
      const offset = 8+(i%2)*2, cx=x+side*(i%2?2:0), cz=z+side*offset;
      m.loft(cx,cz,[[0,5.2,4.8,0x587560],[y*.22,4.8,4.1,0x66815d],[y*.46,2.6,2.4,0x769065],
        [y*.55,.8,1.1,0x6c845d]],6,.63*i);
      for(const k of [-1,1]){
        const tx=cx+k*2.6,tz=cz+k*1.8;
        m.loft(tx,tz,[[y*.25,1.8,1.5,0x3d634f],[y*.43,2.4,2.2,0x578155],[y*.54,.55,.6,0x749253]],5,i+k);
      }
    }
  }
  for(const i of [1,4,7]){
    const [x,y,z]=line[i];
    m.box(x,y-2.0,z,8.6,6.8,8.2,stone);m.box(x,y+1.1,z,9.3,.8,8.8,top);
    m.box(x,y+4.0,z,7.5,5.5,7.1,cut);
    for(const dx of [-2.35,0,2.35]){
      const cx=x+dx,front=z+3.58;
      m.panel([cx-.76,y+2.19,front],[cx+.76,y+2.19,front],[cx+.76,y+4.61,front],[cx-.76,y+4.61,front],stone,10);
    }
    for(const side of [-1,1])for(const offset of [-2.05,.8]){
      const xx=x+side*3.76;
      m.panel([xx,y+2.2,z+offset],[xx,y+2.2,z+offset+1.44],[xx,y+4.6,z+offset+1.44],[xx,y+4.6,z+offset],stone,10);
    }
    m.box(x,y+6.75,z,9.0,.66,8.5,top);
    for(const dx of [-3.4,-1.2,1.2,3.4])for(const dz of [-3.6,3.6])m.box(x+dx,y+7.45,z+dz,1.2,.91,.85,stone);
  }
}
