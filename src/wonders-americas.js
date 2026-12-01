// Landmark models are oriented toward local +Z. Their full silhouettes and
// detail are geometry so the same models can be used in the race and in GLB.
const TAU = 2 * Math.PI;
const limestone = [0xd0bc96, 0xd7c5a3, 0xc9b895, 0xdccdac, 0xb7a98d];
const granite = [0x94917b, 0xa49d85, 0xb9af92, 0x8c8c79, 0xb0a78e];

function fourSides(face, x, y, z) {
  if (face === 0) return [x,y,z];
  if (face === 1) return [z,y,-x];
  if (face === 2) return [-x,y,-z];
  return [-z,y,x];
}

// Irregular terraced peaks have exposed granite scarps and a vegetated crown.
function mountain(m, x, z, levels, sides, seed) {
  const face = [0x666d61,0x7c806d,0x8d8c72,0x737969,0x82846e];
  const green = [0x4b6637,0x5b793f,0x788b47,0x638047,0x819051];
  function point(level, i) {
    const [height,rx,rz,dx,dz] = levels[level];
    const a=TAU*i/sides, flute=1+.075*Math.sin(a*5+seed)+.04*Math.sin(a*3+seed*.9);
    return [x+dx+rx*flute*Math.cos(a),height+(level&&level<levels.length-1?Math.sin(a*3+seed+level)*1.05:0),z+dz+rz*flute*Math.sin(a)];
  }
  for (let j=0;j<levels.length-1;j++) for (let i=0;i<sides;i++) {
    const a=point(j,i), b=point(j,i+1), c=point(j+1,i), d=point(j+1,i+1);
    const vegetated = (i*7+j*5)%13 < (j===levels.length-2?10:4);
    m.tri(b,a,d,(vegetated?green:face)[(i+j*3)%5]);
    m.tri(a,c,d,(vegetated?green:face)[(i*2+j)%5]);
  }
  const last=levels.length-1, top=levels[last];
  for (let i=0;i<sides;i++) m.tri([x+top[3],top[0]+.4,z+top[4]],point(last,i+1),point(last,i),green[i%5]);
}

function incaHouse(m, x, base, z, w, d, h, seed) {
  const p=(a,b,c)=>[x+a,base+b,z+c], wall=granite[(seed+2)%5], light=granite[(seed+3)%5];
  // Four independent enclosing walls, two real trapezoidal doorways and narrow
  // ridge gables. Open roof and doorways read in the aerial pass.
  for (const side of [-1,1]) {
    m.box(x+side*(w*.5-.32),base+h/2,z,.64,h,d,wall);
    const f=side*d*.5;
    for (const sign of [-1,1]) {
      const outer=sign*w*.5, low=sign*w*.155, high=sign*w*.114;
      m.quad(p(outer,0,f),p(low,0,f),p(high,h*.72,f),p(outer,h*.72,f),light);
    }
    m.box(x,base+h*.86,z+f,w,h*.28,.56,wall);
    m.tri(p(-w/2,h,f),p(w/2,h,f),p(0,h+w*.4,f),light);
    m.tri(p(-w*.105,h+.04,f+side*.04),p(w*.105,h+.04,f+side*.04),p(0,h+w*.19,f+side*.04),0x655f50);
  }
  for (let j=0;j<2;j++) for (let i=0;i<3;i++) {
    const a=(-.45+i*.30+(j%2)*.07)*w;
    if (Math.abs(a)<w*.18) continue;
    m.quad(p(a,h*(.19+j*.31),d*.5+.05),p(a+w*.145,h*(.18+j*.31),d*.5+.05),
      p(a+w*.157,h*(.34+j*.31),d*.5+.05),p(a-.04,h*(.35+j*.31),d*.5+.05),granite[(i+j+seed)%5]);
  }
}

export function machuPicchu(m) {
  mountain(m,4,-20,[[0,27,21,0,0],[10,24,19,0,0],[26,18,15,1,-1],[34,15,12,3,-1],
    [41,11,10,5,-1],[44,8.7,8.6,7,-1],[53,6.1,6.6,8,-1],[57,3.1,3.9,8.8,-1]],19,.4);
  // Rock spurs run down the near face, breaking up the big summit into ledges.
  for (const [x,z,rx,rz,y] of [[-11,-15,11,9,29],[16,-14,11,10,38],[22,-21,8,8,29],
    [-3,-12,8,6,21],[6,-13,6,7,32]]) {
    mountain(m,x,z,[[0,rx,rz,0,0],[y*.45,rx*.8,rz*.78,.4,-1],
      [y*.62,rx*.6,rz*.64,1,-1.7],[y,rx*.19,rz*.23,1.8,-2.7]],8,x*.17);
  }
  mountain(m,-23,-13,[[0,19,14,0,0],[9,16,12,0,0],[19,11,9,-1,-1],
    [24,9.6,6.1,-.8,-.5],[30,5.8,5.6,1.2,-1],[34,2.8,2.1,.5,-1]],11,3.4);
  // Fan-shaped agricultural terraces facing the river. Subdividing only the
  // retaining face gives the impression of successive fitted blocks of granite.
  const terrace=(j,t,h,zShift)=>[(t-.5)*(72-j*4.4)+1.1*Math.sin(j*.8),
    h,(23-j*3.7)-15*(2*t-1)**2+1.6*Math.sin(4.6*t+j*.25)+zShift];
  for (let j=0;j<6;j++) {
    const y=j*2.42, n=18;
    for (let i=0;i<n;i++) {
      const u=i/n,v=(i+1)/n;
      const a=terrace(j,u,y,0), b=terrace(j,v,y,0), c=terrace(j,v,y+2.42,-.4), d=terrace(j,u,y+2.42,-.4);
      const half=(a,d,t)=>a.map((v,i)=>v+(d[i]-v)*t), e=half(a,d,.47), f=half(b,c,.47);
      m.quad(a,b,f,e,granite[(i*7+j)%5]);m.quad(e,f,c,d,granite[(i*3+j+1)%5]);
      const back=(t)=>j<5?terrace(j+1,t,y+2.42,0):[terrace(j,t,y+2.42,0)[0],y+2.42,-13];
      m.quad(d,c,back(v),back(u),[0x99a953,0x909f4d,0xa6ae59][j%3]);
    }
    // One staircase connects each landing to the next.
    const x=-4+j*.65, z=terrace(j,.46,y,0)[2];
    for (let n=0;n<6;n++) m.box(x,y+(n+.5)*.4,z+.14-n*.60,2.25,.41,.66,granite[(n+j)%5]);
  }
  for (const [x,z,w,d,h,seed] of [[-17,-7,5.1,5.0,2.9,2],[-10,-7,5.1,5.3,3.2,1],
    [-2,-7,5.5,5.4,3.3,3],[7,-7,5.7,5.6,3.4,2],[14,-8,5.3,5,3.1,1],[20,-9,4.1,4.5,2.8,2]]) {
    incaHouse(m,x,14.52,z+2.35,w,d,h*1.22,seed);
  }
  // Curved, fitted masonry and real window openings on the urban terrace.
  // Each course tapers inwards, with alternating joints and a narrow coping.
  const temple=(i,t,y,r)=>[2.6+r*Math.cos((i+t)*Math.PI/12),14.52+y,-1.1+r*.66*Math.sin((i+t)*Math.PI/12)];
  for(let row=0;row<4;row++)for(let i=0;i<12;i++){
    if((i===3||i===8)&&row===2)continue;
    const r=5.8-row*.10,y=row*.94,stone=granite[(i*5+row*2+i%3)%5];
    const l=row%2?.06:0;
    m.quad(temple(i,l,y,r),temple(i,.995,y+.03,r),temple(i,.995,y+.92,r-.09),temple(i,l,y+.90,r-.09),stone);
    if(row===3)m.quad(temple(i,l,y+.90,r-.09),temple(i,.995,y+.92,r-.09),temple(i,.995,y+.92,r-.69),temple(i,l,y+.90,r-.69),0xb3a780);
  }
  for(const x of [-2.9,8.1])m.box(x,16.24,-2.5,.52,3.44,3.25,0xa0987c);
  incaHouse(m,-11,4.84,13.6,4.7,3.7,2.65,3);
  incaHouse(m,11,7.26,10.1,4.4,3.4,2.35,2);
  // A narrow ribbon of the Urubamba arcs below the archaeological terraces.
  for (let i=0;i<16;i++) {
    function bank(t,edge) {return [(t-.5)*63,.10,25.6-6.5*(2*t-1)**2+1.3*Math.sin(t*4)+edge];}
    const a=i/16,b=(i+1)/16;
    m.quad(bank(a,-1.4),bank(b,-1.4),bank(b,1.4),bank(a,1.4),i%3?0x609a9b:0x70a9a4);
  }
}

export function chichenItza(m) {
  const levels=9, rise=3.12, base=32.2, inset=2.28;
  for (let j=0;j<levels;j++) for (let f=0;f<4;f++) {
    const p=(x,y,z)=>fourSides(f,x,y,z);
    const r=base-j*inset, y=j*rise, cap=r-.62, next=r-inset;
    m.quad(p(-r,y,r),p(r,y,r),p(cap,y+rise,cap),p(-cap,y+rise,cap),limestone[(j+f)%5]);
    m.quad(p(-cap,y+rise,cap),p(cap,y+rise,cap),p(next,y+rise,next),p(-next,y+rise,next),limestone[(j+1)%4]);
    // Horizontal, recessed-looking panel bands flank each axial stair.
    for (const sign of [-1,1]) {
      const panels=Math.max(1,5-Math.floor(j/2)), span=(cap-7.6)/panels;
      for (let k=0;k<panels;k++) {
        const x=sign*(7+k*span+.24), end=x+sign*(span-.42);
        m.quad(p(x,y+.72,r-.09),p(end,y+.72,r-.09),p(end,y+2.16,r-.39),p(x,y+2.16,r-.39),limestone[(j+k+f+3)%5]);
      }
    }
  }
  const count=91, foot=34, top=10.55, H=levels*rise;
  for (let f=0;f<4;f++) {
    const p=(x,y,z)=>fourSides(f,x,y,z);
    for (let i=0;i<count;i++) {
      const z0=foot+(top-foot)*i/count,z1=foot+(top-foot)*(i+1)/count,y0=H*i/count,y1=H*(i+1)/count;
      m.quad(p(-5.25,y0,z0),p(5.25,y0,z0),p(5.25,y1,z0),p(-5.25,y1,z0),limestone[(i+f)%5]);
      m.quad(p(-5.25,y1,z0),p(5.25,y1,z0),p(5.25,y1,z1),p(-5.25,y1,z1),limestone[(i+1)%4]);
    }
    for (const side of [-1,1]) {
      const a=side*5.25,b=side*6.53;
      m.quad(p(a,.58,foot+.2),p(b,.58,foot+.2),p(b,H+.63,top),p(a,H+.63,top),0xd9c6a1);
      m.quad(p(b,0,foot+.2),p(b,.58,foot+.2),p(b,H+.63,top),p(b,H-1.25,top),0xb7a485);
      m.quad(p(a,0,foot+.2),p(a,.58,foot+.2),p(a,H+.63,top),p(a,H-.1,top),0xc3b394);
    }
  }
  m.box(0,H+.18,0,22.3,.36,22.3,0xc8b697);
  m.box(0,H+3.65,-1.14,17.4,6.95,13.8,0xc1ae8e);
  m.box(0,H+3.17,6.0,15.9,5.86,.3,0x5d5a4f);
  for (const x of [-8.12,-2.9,2.9,8.12])m.box(x,H+3.22,7.49,x===-8.12||x===8.12?1.65:1.12,6.12,2.6,0xd5c09d);
  m.box(0,H+6.23,0,18.2,1.05,17.35,0xbda789);
  m.box(0,H+7.11,0,18.6,.73,17.8,0xdaceb0);
  m.box(0,H+7.74,0,18.1,.57,17.2,0xbeaa89);
  for(let i=0;i<12;i++)m.box(-8.1+i*1.48,H+7.15,8.93,1.0,.44,.15,limestone[i%5]);
  // Relief along the upper temple cornice, above the shadowed open portals.
  for(let i=0;i<8;i++){
    const x=-7.63+i*2.18;
    m.quad([x-.51,H+6.15,8.70],[x-.14,H+6.15,8.74],[x+.37,H+6.63,8.72],[x-.01,H+6.63,8.72],0xcaaf82);
    m.quad([x-.01,H+6.63,8.72],[x+.37,H+6.63,8.72],[x+.63,H+6.44,8.72],[x+.28,H+6.44,8.72],0xe1ca9d);
  }
  // Stylized serpent heads at the foot of the northern (front) stair.
  for(const x of [-5.9,5.9]){
    m.box(x,.63,34.15,1.64,1.25,2.28,0xc9b696);
    m.box(x,.97,35.20,1.70,.74,1.79,0xd2c09e);
    m.box(x,.36,35.44,1.51,.26,1.60,0xb4a384);
    const snout=(dx,y,z)=>[x+dx,y,z];
    for(const side of [-1,1]){
      const k=side;
      m.tri(snout(k*.77,1.02,35.17),snout(k*.96,1.41,34.62),snout(k*.86,1.53,35.28),0xd4c5a5);
      m.tri(snout(k*.84,1.29,35.18),snout(k*.90,1.39,34.87),snout(k*.92,1.18,35.02),0x625e50);
      m.tri(snout(k*.73,.79,35.76),snout(k*.72,.76,36.10),snout(k*.69,.45,35.92),0xe2d3b3);
      m.tri(snout(k*.49,1.31,35.57),snout(k*.35,1.34,35.88),snout(k*.61,1.32,35.83),0x877a65);
    }
  }
}

export function christRedeemer(m) {
  mountain(m,0,0,[[0,34,25,0,0],[4.4,30,21,-1,1],[11,23,16,-2,-1],
    [17,14,11,-1,-1],[21.0,9.3,7.1,0,0]],16,2.1);
  // Clusters of low green crowns on the granite shoulders show where
  // Tijuca forest reaches the summit platform, keeping the silhouette open.
  for(let i=0;i<24;i++){
    const a=i*TAU/24+.15*Math.sin(i*1.43),inner=i%3===0,rx=inner?13:22,rz=inner?9:15;
    const x=rx*Math.cos(a)-1,z=rz*Math.sin(a),h=(inner?18.1:12.5)+.7*Math.sin(i*1.14);
    const w=2.6+(i%4)*.73, paints=[0x527543,0x6f924a,0x3c6139,0x597d43];
    m.loft(x,z,[[h-2.7,w*.75,w*.6,paints[(i+2)%4]],[h,w,w*.8,paints[i%4]],
      [h+1.6,w*.5,w*.45,paints[(i+1)%4]]],5,a);
  }
  m.box(0,21.35,0,17.2,.78,11.8,0xa69985);
  m.box(0,21.96,0,15.3,.53,10.5,0xb4a790);
  m.box(0,23.6,0,9.4,3.02,7.0,0x535351);
  m.box(0,25.30,0,10.0,.59,7.6,0x77736a);
  const Y=25.60;
  const soap=0xe9e3d3, light=0xf4eee0, fold=0xcfc8b9, shade=0xb6b1a6;
  const p=(x,y,z)=>[x,Y+y,z];
  const dress=[
    [0,3.95,2.0],[1.7,3.84,1.99],[9,3.22,1.86],[16,3.03,1.73],
    [22.5,3.18,1.69],[26.7,4.4,1.78],[28.8,4.3,1.66],[30.2,2.7,1.47],[30.6,1.47,1.10],
  ];
  function skirt(j,i) {
    const [h,rx,rz]=dress[j],a=i*TAU/32, ripple=(i%2?.13:-.095)*(j<5?1:.41);
    return p((rx+ripple)*Math.cos(a),h,(rz+ripple)*Math.sin(a));
  }
  for(let j=0;j<dress.length-1;j++)for(let i=0;i<32;i++){
    m.quad(skirt(j,i+1),skirt(j,i),skirt(j+1,i),skirt(j+1,i+1),i%2?soap:fold);
  }
  // The mantle crosses the tunic on an asymmetric diagonal, exposing the
  // vertical flutes of the lower robe. Four raised ridges carry it to the hem.
  const mantle=[
    [-3.65,27.5,.99],[-1.7,28.5,1.68],[0,28.1,1.96],[2.35,29.3,1.49],[3.45,26.8,1.1],
    [3.13,16.3,1.14],[2.94,8.12,1.0],[.18,11.5,2.05],[-2.94,13.9,1.32],[-2.75,20.2,1.51],
  ];
  const chest=p(.55,22.5,2.39);
  for(let i=0;i<mantle.length;i++)m.tri(p(...mantle[i]),p(...mantle[(i+1)%mantle.length]),chest,[soap,light,fold,soap][i%4]);
  m.tri(p(-2.78,14.2,1.34),p(.30,21.9,2.45),p(2.42,28.3,1.66),fold);
  m.tri(p(-2.78,14.2,1.34),p(.30,21.9,2.45),p(-.25,20.3,2.37),light);
  m.tri(p(1.96,9.9,1.56),p(.83,21.8,2.35),p(1.21,23.1,2.3),0xd8d0be);
  for(const side of [-1,1]){
    // Cross sections along each broad sleeve. Raised shoulder, low triangular
    // drape at the elbow, narrow open cuff and a separately modeled hand.
    const sleeve=[[2.7,29.82,22.6,1.36],[5.3,30.30,22.1,1.45],[8.3,30.06,23.8,1.34],
      [12.3,29.67,24.8,1.13],[15.6,29.6,26.87,.86]];
    const ring=([x,top,bot,d],i)=>p(side*x,[top,top-.42,bot,bot+.35,top-.56][i],
      [-.25,d,.58*d,-.89*d,-d][i]);
    for(let j=0;j<sleeve.length-1;j++)for(let i=0;i<5;i++)
      m.quad(ring(sleeve[j],i),ring(sleeve[j],(i+1)%5),ring(sleeve[j+1],(i+1)%5),ring(sleeve[j+1],i),[light,soap,fold,shade,soap][i]);
    for(let i=1;i<4;i++)m.tri(ring(sleeve.at(-1),0),ring(sleeve.at(-1),i),ring(sleeve.at(-1),i+1),fold);
    m.tri(p(side*5.0,29.94,1.44),p(side*7.0,23.04,1.04),p(side*5.97,25.65,1.39),fold);
    m.tri(p(side*8.32,29.58,1.37),p(side*11.2,25.05,1.02),p(side*10.20,25.4,1.11),light);
    m.bar(p(side*15.1,28.32,.02),p(side*16.74,28.62,.19),.49,soap,7);
    // Palm up, fingers resting almost level, thumb raised toward the viewer.
    m.loft(side*17.15,.18,[[Y+28.25,.89,.5,fold],[Y+28.57,1.1,.68,soap],[Y+28.86,.93,.50,light]],8,.05);
    for(let i=0;i<4;i++){
      const zz=-.18+i*.245, len=[1.3,1.61,1.52,1.17][i];
      m.bar(p(side*17.58,28.63,zz),p(side*(17.58+len),28.71+i*.028,zz+.045),.145,soap,5);
    }
    m.bar(p(side*16.96,28.63,.45),p(side*17.46,29.04,1.08),.20,light,5);
  }
  // Deco planes build the face and hair separately from the long body.
  m.loft(0,.02,[[Y+30.25,1.19,.85,fold],[Y+32.2,1.15,.92,soap]],12);
  m.loft(0,-.12,[[Y+30.94,1.44,1.07,fold],[Y+32.18,1.59,1.14,soap],
    [Y+34.92,1.41,1.21,soap],[Y+36.54,1.08,1.0,light],[Y+36.89,.40,.51,light]],12,.12);
  const cheeks=[[-1.05,34.81,.88],[-.76,35.71,1.02],[.71,35.71,1.02],[1.05,34.81,.88],
    [.90,33.32,1.07],[.45,32.56,1.18],[0,32.38,1.17],[-.53,32.58,1.17],[-.92,33.35,1.03]];
  for(let i=0;i<cheeks.length;i++)m.tri(p(...cheeks[i]),p(...cheeks[(i+1)%cheeks.length]),p(0,34.02,1.43),i%3?soap:light);
  for(const s of [-1,1]){
    m.tri(p(s*.11,34.6,1.42),p(s*.83,34.58,1.18),p(s*.46,34.77,1.36),fold);
    m.tri(p(s*.21,34.39,1.39),p(s*.76,34.47,1.23),p(s*.54,34.30,1.34),0x8e897f);
    m.tri(p(s*1.08,35.24,.91),p(s*1.45,34.63,.62),p(s*1.36,31.44,.82),fold);
    m.tri(p(s*1.08,35.24,.91),p(s*1.36,31.44,.82),p(s*1.0,32.64,1.02),soap);
  }
  m.tri(p(0,34.67,1.44),p(-.18,33.80,1.4),p(.04,33.83,1.73),light);
  m.tri(p(0,34.67,1.44),p(.25,33.81,1.39),p(.04,33.83,1.73),shade);
  m.tri(p(-.45,33.38,1.36),p(.45,33.38,1.36),p(0,33.30,1.45),0xadab9d);
  // Raised planes on the cheeks, mustache and long center-parted hair remain
  // readable against the white mantle without drawing dark outlines.
  for(const side of [-1,1]){
    const s=side;
    m.tri(p(s*.20,33.68,1.50),p(s*.71,33.35,1.29),p(s*.35,33.47,1.49),fold);
    m.tri(p(s*.85,34.15,1.24),p(s*.68,33.46,1.34),p(s*.32,33.82,1.46),light);
    m.tri(p(s*.74,33.29,1.27),p(0,32.42,1.35),p(s*.20,32.84,1.45),fold);
    for(let i=0;i<3;i++){
      const a=.77+i*.18;
      m.tri(p(s*a,35.91-i*.23,.85),p(s*(a+.13),35.79-i*.24,.94),p(s*(a+.31),32.27-i*.33,.97-i*.10),fold);
    }
    // The raised collar sweeps around the shoulders before the robe falls
    // in shallow folds. Thin relief catches the moving side light.
    m.quad(p(s*.08,27.12,2.08),p(s*.17,26.88,2.13),p(s*2.49,28.86,1.72),p(s*2.60,29.30,1.55),light);
    m.tri(p(s*1.25,27.47,2.02),p(s*2.84,29.16,1.36),p(s*1.31,27.72,2.05),fold);
  }
  for(let j=0;j<7;j++){
    const x=(j-3)*.70,fr=2.07-.48*Math.abs(x)/2.1;
    m.tri(p(x-.055,.21,fr),p(x+.13,.23,fr+.09),p(x*.78,9.85+Math.sin(j)*1.3,fr*.94),light);
  }
}
