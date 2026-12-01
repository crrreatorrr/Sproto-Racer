const tau=2*Math.PI;
export function island(m,rx,rz,rise,seed=1){
  const n=14,rows=[],shift=.45*Math.sin(seed),rock=[0x887c6b,0xa9977d,0xc4aa80];
  // The sheltered flank widens into a sand spit, while folded rocks break the
  // exposed flank into a series of ledges above the narrow wet-sand margin.
  for(let level=0;level<6;level++){
    const row=[];
    for(let i=0;i<n;i++){
      const a=tau*i/n+shift,lee=.5+.5*Math.sin(a+.77+seed*.41);
      const serration=.76+.13*Math.sin(a*3+seed)+.056*Math.cos(a*5+seed*2.1);
      const rr=[1.03,.98,.92,.85-lee*.16,.72-lee*.18,.53][level];
      const h=[-.31,.075,.36,rise*(.19+.16*(1-lee)),rise*(.72+.14*Math.sin(a*2+seed)),rise][level];
      row.push([rx*Math.cos(a)*rr*serration+level*.21,h,rz*Math.sin(a)*rr*(serration+.03*Math.sin(i))+level*.12]);
    }
    rows.push(row);
    if(level===0)continue;
    m.surface(level<4?5:4);
    for(let i=0;i<n;i++){
      const j=(i+1)%n;
      const col=level===1?0xd3eee2:level===2?0xf4e2b6:level===3?0xedc78d:level===4?rock[(i+Math.floor(seed)+n)%3]:0x9ea061;
      m.quad(rows[level-1][i],rows[level-1][j],row[j],row[i],col,.95+.055*Math.sin(i+seed));
    }
  }
  m.surface(4);
  for(let i=0;i<n;i++)m.tri(rows[5][i],rows[5][(i+1)%n],[1.3,rise,1.0],0xb7b36d);
}
export function headlands(b,sea){
  for(let head=0;head<7;head++){
    const angle=head*tau/7+.2,rad=1840+Math.sin(head*3.715)*160;
    const m=b.model(rad*Math.sin(angle),sea,rad*Math.cos(angle),angle+.18);
    m.surface(4);let prev;
    for(let k=0;k<=23;k++){
      const u=k/23,shape=Math.pow(Math.max(0,Math.sin(Math.PI*u)),.62);
      const z=39*Math.sin(u*10+head)+48*Math.sin(u*4.6+head*.7),x=(u-.5)*1320;
      const h=shape*(136+65*Math.sin(u*8+head)+46*Math.sin(u*17+head*.53)+32*Math.cos(u*31));
      const r=[[x,.02,z-150*shape],[x+3,7*shape,z-136*shape],[x-3,h*.18,z-103*shape],
        [x+9,h*.52,z-70*shape],[x-5,h*.77,z-47*shape],[x+5,h,z+3*shape],[x+4,h*.81,z+61*shape],[x,0,z+181*shape]];
      if(prev)for(let j=0;j<r.length-1;j++)m.quad(prev[j],r[j],r[j+1],prev[j+1],[0xe4c890,0xc3ac83,0x73976b,0x72937b,0x5d8472,0x75987e,0x839c83][j],.92+.06*Math.sin(k+j));
      prev=r;
    }
  }
}
