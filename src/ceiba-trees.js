const tau=2*Math.PI;
const bark=[0x5f5145,0x7a6950,0x8d795e],moss=0x7e874a;

export function crown(m,x,y,z,radius,height,seed,kind){
  const [wx,wy,wz]=m.localToWorld([x,y,z]);
  m.canopy.push({x:wx,y:wy,z:wz,radius:radius*m.scale,height:height*m.scale,seed,kind});
}
// Sweep a tapering irregular tube about the branch tangent; the joints share
// their end ring so a split limb has a continuous silhouette from every angle.
function limb(m,points,radii,n,seed,paint){
  const rings=points.map((p,i)=>{
    const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];
    let dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2],L=Math.hypot(dx,dy,dz);
    dx/=L;dy/=L;dz/=L;
    const h=Math.hypot(dx,dz)||1;
    const ux=dz/h,uz=-dx/h,vx=dy*uz,vy=dz*ux-dx*uz,vz=-dy*ux;
    return Array.from({length:n},(_,j)=>{
      const f=tau*j/n+seed,r=radii[i],c=Math.cos(f)*r,s=Math.sin(f)*r;
      return [p[0]+ux*c+vx*s,p[1]+vy*s,p[2]+uz*c+vz*s];
    });
  });
  for(let i=0;i<rings.length-1;i++)for(let j=0;j<n;j++)m.quad(rings[i][j],rings[i][(j+1)%n],rings[i+1][(j+1)%n],rings[i+1][j],paint,.87+.13*((j*3)%5)/4);
}
function liana(m,a,b,drop,seed){
  const steps=7,pts=[];
  for(let i=0;i<=steps;i++){
    const t=i/steps,loop=Math.sin(Math.PI*t);
    pts.push([a[0]+(b[0]-a[0])*t+.4*loop*Math.cos(seed+t*6.7),
      a[1]+(b[1]-a[1])*t-drop*4*t*(1-t),a[2]+(b[2]-a[2])*t+.28*loop*Math.sin(seed+t*9.2)]);
  }
  limb(m,pts,pts.map((_,i)=>.18+.04*Math.sin(i+seed)),3,.3,0x586541);
  m.surface(0);
  for(let i=1;i<steps;i+=2){
    const [x,y,z]=pts[i],side=i%4===1?1:-1;
    m.quad([x,y,z],[x+.49*side,y+.24,z+.17],[x+1.03*side,y-.34,z+.1],[x+.43*side,y-.32,z-.04],0x6a834b);
  }
  m.surface(1);
}
function orchid(m,x,y,z,seed){
  m.surface(0);
  for(let j=0;j<3;j++){
    const xx=x+Math.sin(j*2+seed)*.52,zz=z+Math.cos(j*.9)*.42,yy=y+.25*j;
    m.bar([x,y-.58,z],[xx,yy,zz],.045,0x61744c,3);
    for(let k=0;k<5;k++){
      const a=tau*k/5,dx=.31*Math.cos(a),dy=.28*Math.sin(a);
      m.tri([xx,yy,zz],[xx+dx-dy*.51,yy+dy+dx*.51,zz+.08],[xx+dx+dy*.51,yy+dy-dx*.51,zz+.12],k%2?0xd594ba:0xe8b0d0);
    }
  }
  m.surface(1);
}
export function ceiba(m,H,seed,hero=false){
  m.surface(1);
  const R=H*.115,n=hero?13:6,twist=seed*.32;
  let prev;
  const levels=hero?[[0,1.54],[.12,1.18],[.29,.86],[.52,.68],[.65,.45],[.71,.29]]:[[0,1.54],[.16,1.07],[.45,.74],[.71,.29]];
  for(let k=0;k<levels.length;k++){
    const [y,r]=levels[k];
    const ring=Array.from({length:n},(_,j)=>{
      const a=j*tau/n+twist+.14*y,flute=1+(.16-.13*y)*Math.sin(a*5+.2);
      return [Math.cos(a)*R*r*flute+R*.25*y,y*H,Math.sin(a)*R*r*flute-R*.17*y];
    });
    if(prev)for(let j=0;j<n;j++)m.quad(prev[j],prev[(j+1)%n],ring[(j+1)%n],ring[j],bark[(j%3===0)?0:1],.93+.06*Math.sin(j));
    prev=ring;
  }
  const roots=hero?8:4;
  for(let j=0;j<roots;j++){
    const a=twist+j*tau/roots,dx=Math.cos(a),dz=Math.sin(a),L=H*(.36+.04*Math.sin(seed+j));
    const p=(d,w,y)=>[dx*d-dz*w,y,dz*d+dx*w];
    const shape=hero?[[.11,.56,.0],[.21,.31,.48],[.48,.16,.20],[.73,.086,.054],[1,.022,.0]]:[[.11,.56,0],[.21,.31,.48],[.58,.14,.13],[1,.022,0]];
    let previous;
    for(let k=0;k<shape.length;k++){
      const [t,w,h]=shape[k],bend=R*.36*Math.sin(t*4.2+seed+j)*t;
      const row=[p(L*t,bend-R*w,-.22),p(L*t,bend,H*h+.32),p(L*t,bend+R*w,-.22)];
      if(previous){
        m.quad(previous[0],previous[1],row[1],row[0],j%3?bark[0]:moss);
        m.quad(previous[1],previous[2],row[2],row[1],bark[2]);
      }
      previous=row;
    }
    if(hero&&j%2===0){
      limb(m,[p(L*.66,.03,H*.052),p(L*.85,R*.31,.59),p(L*1.05,R*.71,.13)],[.59,.37,.07],4,a,bark[1]);
      if(j===2||j===6)orchid(m,...p(R*1.21,R*.16,H*.15),seed+j);
    }
  }
  const branchCount=hero?6:4;
  for(let j=0;j<branchCount;j++){
    const a=seed+j*tau/branchCount,dx=Math.cos(a),dz=Math.sin(a),w=H*(.30+.045*Math.sin(j+seed));
    const p=(d,side,h)=>[dx*d-dz*side+R*.15,h*H,dz*d+dx*side-R*.07];
    const knee=p(w*.45,-R*.11,.63+(j%2)*.043),elbow=p(w*.77,R*.10,.70+(j%3)*.035);
    const tip=p(w,R*.18,.81+(j%2)*.035);
    if(hero){
      limb(m,[p(0,0,.45+(j%2)*.065),knee,elbow,tip],[R*.50,R*.39,R*.25,R*.075],5,a,bark[j%3]);
      const fork=p(w*.94,-R*.95,.83-(j%3)*.035);
      limb(m,[knee,p(w*.69,-R*.71,.79),fork],[R*.25,R*.12,R*.035],4,a,bark[(j+1)%3]);
      if(j%2===0)liana(m,knee,fork,H*(.24+.023*(j%3)),seed+j);
    }else limb(m,[p(0,0,.49),knee,tip],[R*.45,R*.24,R*.065],4,a,bark[1]);
    crown(m,...tip,H*(hero?.19:.23),H*.15,seed+j,hero?'hero':'branch');
  }
  crown(m,R*.27,H*.91,0,H*.27,H*.14,seed+2,hero?'hero':'branch');
}
