// Workboat, lighthouse and lock are modeled in metres, in a +Z front view.
const tau=Math.PI*2, cream=0xf5ebd5,red=0xc64d3f,iron=0x354952,brass=0xc49c57,
 timber=0x946342,teal=0x2b7371,edge=0x68aca0;

export function lighthouse(m,y){
  const ring=(h,r,c)=>[y+h,r,r,c];
  const radius=h=>8.42-h*.134;
  m.surface(1);
  m.loft(0,0,[ring(0,8.87,0x947d67),ring(.53,8.87,cream),ring(.92,8.57,cream),
    ring(2.62,8.10,red),ring(8.88,7.31,cream),ring(16.2,6.25,red),ring(22.9,5.40,cream),
    ring(30.70,4.35,0xe8d4b6),ring(31.34,4.58,0xe9d6ad),ring(31.72,4.76,iron)],21,.02);
  // Applied stone surrounds stand proud of recessed, glazed openings. A visible
  // reveal and projecting sill remain legible at chase-camera distances.
  function aperture(h,a,w,H,door=false){
    const ca=Math.cos(a),sa=Math.sin(a);
    const q=(x,up,depth)=>[(radius(h+up)+depth)*sa+x*ca,y+h+up,(radius(h+up)+depth)*ca-x*sa];
    const panel=(lo,hi,down,up,d,c)=>m.quad(q(lo,down,d),q(hi,down,d),q(hi,up,d),q(lo,up,d),c);
    m.surface(4);panel(-w*.62,w*.62,-.15,H+.22,.14,0xb39e85);
    for(const i of [-1,1]){
      const a=i*w*.48,b=i*w*.58;
      m.quad(q(a,0,.17),q(a,H,.17),q(a,H,.65),q(a,0,.65),0x867769);
      panel(Math.min(a,b),Math.max(a,b),0,H,.65,0xd8c5a3);
    }
    m.surface(door?3:0);panel(-w*.48,w*.48,0,H,.20,door?0x34615c:0x42677a);
    const W=door?.13:.08;
    panel(-W,W,0,H,.26,door?0x48675a:iron);
    if(!door)panel(-w*.48,w*.48,H*.53,H*.53+.10,.26,iron);
    m.surface(4);
    panel(-w*.67,w*.67,-.17,.01,.78,cream);
    for(let j=0;j<8;j++){
      const arch=(i,r)=>q(Math.cos(Math.PI*i/8)*r,H+Math.sin(Math.PI*i/8)*r*.79,.66);
      m.quad(arch(j,w*.47),arch(j+1,w*.47),arch(j+1,w*.63),arch(j,w*.63),j%2?0xd6bea0:cream);
    }
  }
  aperture(.50,0,2.62,3.81,true);
  for(const [h,a] of [[9.8,0],[19.4,.02],[27.0,-.08],[12.9,1.79],[21.6,-1.62],[15.5,3.04]])aperture(h,a,1.32,2.08);
  m.surface(4);
  for(let i=0;i<3;i++)m.box(0,y+.10+i*.17,9.63-i*.57,3.8-i*.11,.22+i*.32,.68,0xcab99b);
  m.surface(2);
  m.loft(0,0,[ring(31.62,4.65,iron),ring(32.35,5.89,0x427071),ring(32.58,5.95,0xbebba8),
    ring(32.98,5.93,iron),ring(33.12,5.72,0x627575)],18);
  const pt=(r,h,a)=>[r*Math.cos(a),y+h,r*Math.sin(a)];
  for(let i=0;i<15;i++){
    const a=i*tau/15,b=(i+1)*tau/15;
    m.bar(pt(5.69,33.04,a),pt(5.69,35.26,a),.11,iron);
    for(const h of [34,35.18])m.bar(pt(5.69,h,a),pt(5.69,h,b),.105,iron);
    if(i%3===0)m.bar(pt(4.18,30.40,a),pt(5.72,32.48,a),.22,iron);
  }
  m.loft(0,0,[ring(33.04,3.84,iron),ring(33.53,3.78,0x637b81),ring(33.72,3.65,0x71848a)],12);
  // Partly open glazed lantern with inner Fresnel rings; visible framing and
  // the light chamber read through opposing open panels from the approach.
  for(let i=0;i<12;i++){
    const a=i*tau/12,b=(i+1)*tau/12;
    m.bar(pt(3.56,33.6,a),pt(3.56,37.93,a),.135,iron);
    m.bar(pt(3.56,36.19,a),pt(3.56,36.19,b),.082,iron);
    if(i>=5&&i<=10)m.quad(pt(3.52,33.7,a),pt(3.52,33.7,b),pt(3.52,37.9,b),pt(3.52,37.9,a),i%2?0x78a5ae:0x76a4b6);
  }
  m.loft(0,0,[ring(33.6,.5,iron),ring(34.3,.50,brass),ring(34.68,1.43,0xf3be70),ring(35.55,1.72,0xffe9aa),
    ring(36.5,1.45,0xffcc72),ring(36.91,1.01,brass)],14);
  m.loft(0,0,[ring(37.86,3.86,iron),ring(38.18,4.63,red),ring(38.55,4.61,0xd66a4d),
    ring(41.35,.58,red),ring(41.54,.46,brass),ring(42.78,.13,brass)],16);
  for(let i=0;i<8;i++)m.bar(pt(4.58,38.50,i*tau/8),pt(.59,41.32,i*tau/8),.076,0xa74c36,3);
}

export function lock(m,y){
  m.surface(4);
  for(const side of [-1,1]){
    const x=side*15.3;
    m.loft(x,0,[[y-1,5.8,7.75,0x857d6d],[y+3.0,5.13,7.25,0xa19983],[y+9.6,4.29,6.75,0xb3ad92],[y+10.12,4.58,6.99,0xd7c8ab],[y+10.7,4.48,6.94,0xbba990]],6,.49);
    m.surface(2);m.box(side*10.8,y+12.4,0,2.23,22.75,2.99,teal);
    // Mitered leaf and bracing terminate at the raised gate's central clasp.
    const map=(t,h,off)=>[side*(.22+10.1*t),y+h,1.65-2.45*t+off];
    m.quad(map(0,.22,0),map(1,.22,0),map(1,12.1,0),map(0,12.1,0),teal);
    m.quad(map(0,.22,-.91),map(0,.22,0),map(0,12.1,0),map(0,12.1,-.91),0x385d60);
    for(const h of [.58,3.98,7.67,11.73]){
      m.bar(map(0,h,.21),map(1,h,.21),.43,edge);
      m.bar(map(0,h+.22,.50),map(1,h+.22,.50),.13,0xb5cab0);
    }
    for(let j=0;j<3;j++){
      const h=.72+j*3.72;
      m.bar(map(0,h,.49),map(.5,h+3.25,.49),.32,0x6bb6a7);
      m.bar(map(.5,h+3.25,.49),map(1,h,.49),.32,0x579188);
    }
    for(const h of [.7,5.0,9.55])m.loft(side*10.45,-.80,[[y+h,.59,.56,iron],[y+h+1.24,.59,.56,brass],[y+h+1.48,.40,.40,iron]],6);
    // Upper catwalk rail and maintenance ladder on the concrete abutments.
    for(let j=0;j<4;j++)m.bar([x-2.3,y+10.6,-3+j*2.0],[x-2.3,y+12.8,-3+j*2.0],.11,iron);
    m.bar([x-2.3,y+12.75,-3],[x-2.3,y+12.75,3],.12,iron);
    for(const dx of [-.52,.52])m.bar([x+dx,y+.75,5.8],[x+dx,y+10.85,5.8],.10,iron);
    for(let j=0;j<9;j++)m.bar([x-.52,y+1.45+j,5.8],[x+.52,y+1.45+j,5.8],.095,brass);
  }
  for(const z of [-1.05,1.05])m.box(0,y+22.35,z,24,1.1,.69,teal);
  for(let i=0;i<5;i++)m.bar([-10+i*4.2,y+22.7,-1.0],[-6+i*4.2,y+22.7,1.0],.17,edge);
  const wheel=a=>[-6+3.09*Math.cos(a),y+26+3.09*Math.sin(a),1.18];
  for(let i=0;i<16;i++){const a=tau*i/16;m.bar(wheel(a),wheel(a+tau/16),.31,teal);
    if(i%2===0)m.bar(wheel(a),[-6,y+26,1.18],.19,edge);}
  m.bar([-6.6,y+26,1.0],[-5.3,y+26,1.0],.62,brass,8);
  m.bar([-2,y+24.5,0],[5.5,y+24.5,0],1.27,0x857665,10);
  for(let j=0;j<8;j++){const x=-2+j*.91;m.bar([x,y+24.5,0],[x+.22,y+24.5,0],1.48,j%3?0x5c6968:brass,8);}
  for(const x of [-.95,4.3])m.bar([x,y+24.2,1.04],[x,y+12.28,1.04],.10,iron,5);
}
export function sailboat(m){
  m.surface(3);
  const rib=[[ -6.3,.58],[-4.85,1.8],[-.9,2.38],[2.9,2.1],[5.44,1.15],[7.4,.07]];
  for(let i=0;i<rib.length-1;i++)for(const side of [-1,1]){
    const row=(idx)=>{const [z,w]=rib[idx];return [[0,-.57,z],[side*w*.68,.04,z],[side*w,.94,z],
      [side*w*1.014,1.22,z],[side*w,1.54+.05*Math.abs(z),z],[0,1.43+.06*Math.abs(z),z]];};
    const a=row(i),b=row(i+1);
    const colors=[0x584437,0x96613c,cream,0x6a432e,0xc39361];
    for(let k=0;k<5;k++)m.quad(a[k],b[k],b[k+1],a[k+1],colors[k]);
  }
  m.box(0,1.92,-.80,2.2,.92,2.90,0xe5d5af);
  m.box(0,2.45,-.80,2.45,.19,3.12,timber);
  for(const x of [-1.12,1.12])m.box(x,2.0,-.80,.06,.35,1.68,0x486b78);
  m.bar([0,1.43,1.21],[0,15.65,.88],.155,0xaf8a5b,6);
  m.bar([0,3.0,.89],[-.26,3.12,-5.75],.13,timber,5);
  m.surface(6);
  for(const [top,foot,base,paint] of [[15.2,-5.7,3.14,0xf3dfb9],[13.9,6.65,2.06,0xf9edcf]]){
    const peak=[0,top,.89],corner=[0,base,foot],tack=[0,base,.92];
    const mid=[.65,base+(top-base)*.31,(foot+.9)*.5];
    m.tri(peak,mid,corner,paint);m.tri(peak,tack,mid,paint);m.tri(tack,corner,mid,paint);
  }
  m.surface(0);
  for(const tip of [[0,1.69,-6.12],[0,1.86,7.33],[-2.05,1.62,-.62],[2.05,1.62,-.62]])m.bar([0,15.22,.88],tip,.044,0x786c50,3);
  m.tri([0,15.57,.9],[0,15.12,.9],[.11,15.32,-.35],red);
}

export function keeperCottage(m,y){
  const x=-13.6,z=-4.9,rubble=0xad9a7d;
  m.surface(4);
  m.loft(x,z,[[y-9,9.1,5.7,0x897b67],[y-2.2,8.7,5.25,rubble],[y+.07,8,4.95,0xc0ad8f]],7,.22);
  m.surface(1);
  m.box(x,y+2.65,z,12.6,5.3,7.45,0xf2e7d1);
  for(const side of [-1,1]){
    const xx=x+side*6.32;
    m.tri([xx,y+5.28,z-3.72],[xx,y+7.74,z],[xx,y+5.28,z+3.72],0xe8dbc6);
  }
  m.surface(4);
  const roof=(a,h,c)=>[x+a,y+h,z+c];
  m.quad(roof(-6.87,5.15,4.13),roof(6.87,5.15,4.13),roof(6.87,7.88,0),roof(-6.87,7.88,0),0xab624b);
  m.quad(roof(-6.87,7.88,0),roof(6.87,7.88,0),roof(6.87,5.15,-4.13),roof(-6.87,5.15,-4.13),0xb56f51);
  for(let i=-5;i<=5;i++){
    m.bar(roof(i*1.17,5.19,4.15),roof(i*1.17,7.90,.03),.088,0x93583f,3);
  }
  m.box(x-4.7,y+7.75,z-.76,1.10,2.46,1.22,0xbf957d);
  m.box(x-4.7,y+9.03,z-.76,1.42,.26,1.5,0xe4d3ad);
  m.surface(3);
  m.box(x,y+1.72,z+3.79,1.84,3.40,.29,0x546c62);
  m.bar([x-.78,y+3.47,z+3.98],[x+.80,y+3.47,z+3.98],.13,cream,4);
  for(const side of [-1,1]){
    const xx=x+side*3.84;
    m.box(xx,y+2.83,z+3.77,2.11,1.94,.16,0x627e88);
    m.box(xx,y+1.84,z+3.97,2.44,.19,.40,cream);
    m.box(xx,y+2.83,z+3.91,.13,1.89,.09,cream);
    m.box(xx,y+2.85,z+3.91,2.08,.11,.09,cream);
    for(const j of [-1,1])m.box(xx+j*1.35,y+2.80,z+3.85,.50,1.93,.14,0x54716c);
  }
  m.surface(4);
  for(let i=0;i<6;i++){
    const a=.05+i*.29,b=a+.27,r=16.3;
    const p=(t,rr,h)=>[Math.cos(t)*rr,y+h,Math.sin(t)*rr];
    m.quad(p(a,r,-4.6),p(b,r,-4.6),p(b,r,.7),p(a,r,.8),rubble);
    m.quad(p(a,r,.8),p(b,r,.7),p(b,r-.93,.84),p(a,r-.93,.9),cream);
  }
}
