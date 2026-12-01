// Mid-storey thickets fill the gaps between buttressed ceibas. Each anchor
// hosts a textured crown above a trunk or the sloping forest floor.

const bark = [0x534c39, 0x6c5940, 0x544a36];

export function addThickets(builder, core) {
  let seed = 808;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const route = [];
  for (let s = 0; s < core.length; s += 7) {
    const f = {};
    core.evalFrame(s, f);
    const lane = core.sky.lanes.find(lane => s >= lane.start && s <= lane.end);
    route.push([f.centerX, f.centerZ, Math.max(f.width / 2, (lane?.width ?? 0) / 2)]);
  }
  // Layer a broken wall of mid-storey vegetation behind the foreground
  // trunks. Clumps step up the slopes and keep the sightlines to falls clear.
  for (let s=3; s<core.length; s+=31) {
    const f={};core.evalFrame(s,f);
    const sec=core.sections[f.index], u=(s-sec.start)/(sec.end-sec.start);
    for(const side of [-1,1]){
      if((f.index===0&&side===1&&u<.64)||(f.index===8&&side===-1&&u<.56)||
         (f.index===10&&side===1&&u>.39&&u<.88)||(f.index===9&&u>.22&&u<.73))continue;
      for(let layer=0;layer<2;layer++){
        const r=layer?24+rand()*16:6+rand()*9, off=f.width/2+(layer?72:11)+r+rand()*(layer?37:8);
        const x=f.centerX+side*off*f.rightX,z=f.centerZ+side*off*f.rightZ;
        if(route.some(([a,b,w])=>(x-a)**2+(z-b)**2<(w+r+5)**2))continue;
        const y=(f.index===7||f.index===8?-6.2:Math.max(-6.2,f.centerY-6.8))+(layer?r*.41:1.6);
        builder.canopy.push({x,y,z,radius:r,height:r*(layer?.94:.76),seed:rand()*78,kind:'understory'});
      }
    }
  }
  for (let s = 10; s < core.length; s += 37) {
    const f = {}; core.evalFrame(s, f);
    for (const side of [-1, 1]) {
      const radius = 18 + rand() * 13;
      const off = f.width / 2 + radius + 7 + rand() * 10;
      const x = f.centerX + side * off * f.rightX, z = f.centerZ + side * off * f.rightZ;
      // Leave the primary waterfall vistas open on their viewing side.
      const section = core.sections[f.index];
      const u = (s - section.start) / (section.end - section.start);
      if ((f.index === 0 && side === 1 && u < .59) ||
          (f.index === 8 && side === -1 && u < .51) ||
          (f.index === 10 && side === 1 && u > .44 && u < .83)) continue;
      if (route.some(([a,b,half]) => (x-a)**2 + (z-b)**2 < (half + radius + 4)**2)) continue;
      const base = f.index === 7 || f.index === 8 ? -6.7 : Math.max(-6.7, f.centerY - 6.6);
      const m = builder.model(x, base, z, rand() * Math.PI);
      const height = (f.index === 7 || f.index === 8 ? 20 : 28) + rand() * 23;
      m.surface(1);
      m.bar([0,-3,0], [1.5,height,1.2], 1.48, bark[Math.floor(rand()*3)], 4);
      builder.canopy.push({x,y:base+height,z,radius,height:radius*.68,seed:rand()*19,kind:'thicket'});
      if (Math.floor(s/37)%3!==0){
        builder.canopy.push({x:x+side*3,y:base+4.3,z:z+4,radius:radius*.49,height:6.5,seed:rand()*23,kind:'understory'});
      }
    }
  }
}
