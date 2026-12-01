// Static low-poly scenery is baked by spatial cell, so a whole circuit shares one
// material while the renderer can cull distant districts independently.
import * as T from 'three';
const TAU = Math.PI * 2;
export function scenery(core, name, surfaceMaterial) {
  const group = new T.Group();
  group.name = name;
  const bins = new Map(), parcelCenters = new Set(), parcelParts = [], occupied = [], landmarks = [], foliage=[], canopy=[];
  const color = new T.Color(), frames = [];
  for (let s=0; s<core.length; s+=6) {
    const f={}; core.evalFrame(s,f);
    const lane=core.sky?.lanes.find(l=>s>=l.start&&s<=l.end);
    frames.push([f.centerX,f.centerZ,Math.max(f.width/2,lane?.width/2||0)]);
  }
  const material = surfaceMaterial ?? new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide,flatShading:true});
  function station(s) { const f={}; core.evalFrame(s,f); return f; }
  function place(s, lateral, radius, label, options={}) {
    const f=station(s), sign=Math.sign(lateral)||1;
    for (let extra=0; extra<250; extra+=10) {
      const x=f.centerX+f.rightX*(lateral+extra*sign), z=f.centerZ+f.rightZ*(lateral+extra*sign);
      // Three metres covers the half spacing of the sampled route centreline.
      if (frames.some(([a,b,w])=>Math.hypot(a-x,b-z)<w+radius+9)) continue;
      if (occupied.some(([a,b,r])=>Math.hypot(a-x,b-z)<r+radius+2)) continue;
      occupied.push([x,z,radius]);
      parcelCenters.add(x+','+z);
      const site={x,z,deck:f.centerY,yaw:Math.atan2(f.rightZ,-f.rightX),s};
      if(options.landmark)landmarks.push({name:label,x,z,s,y:f.centerY});
      return site;
    }
  }
  function at(sector,u) { const sec=core.sections[sector];return sec.start+(sec.end-sec.start)*u; }
  function model(x,y,z,yaw=0,scale=1,buckets=bins) {
    const key=Math.floor(x/320)+','+Math.floor(z/320);
    let bin=buckets.get(key),surface=0;
    const parcel=buckets===bins && parcelCenters.has(x+','+z);
    if(parcel||!bin){
      bin={position:[],color:[],surface:surfaceMaterial?[]:null};
      if(parcel)parcelParts.push(bin);
      else buckets.set(key,bin);
    }
    const c=Math.cos(yaw)*scale,s=Math.sin(yaw)*scale;
    function vert([a,b,d]) {bin.position.push(x+a*c+d*s,y+b*scale,z-a*s+d*c);if(bin.surface)bin.surface.push(a,b,d,surface);}
    function tri(a,b,d,paint,tone=1) {
      vert(a);vert(b);vert(d);color.setHex(paint).multiplyScalar(tone);
      for(let i=0;i<3;i++)bin.color.push(color.r,color.g,color.b);
    }
    function quad(a,b,c,d,paint,tone=1) {tri(a,b,d,paint,tone);tri(b,c,d,paint,tone);}
    // The same surface attribute stores explicit UVs on inset decorative panels.
    function panel(a,b,c,d,paint,slot) {
      const start=bin.surface.length;
      quad(a,b,c,d,paint);
      const uv=[[0,0],[1,0],[0,1],[1,0],[1,1],[0,1]];
      uv.forEach(([u,v],i)=>{const k=start+i*4;bin.surface[k]=u;bin.surface[k+1]=v;bin.surface[k+3]=slot;});
    }
    function box(cx,cy,cz,w,h,d,paint) {
      const a=w/2,b=h/2,c=d/2;
      const point=(i,j,k)=>[cx+i*a,cy+j*b,cz+k*c];
      for(const i of [-1,1]){
        quad(point(i,-1,-i),point(i,-1,i),point(i,1,i),point(i,1,-i),paint);
        quad(point(-i,i,-1),point(i,i,-1),point(i,i,1),point(-i,i,1),paint);
        quad(point(-i,-1,i),point(i,-1,i),point(i,1,i),point(-i,1,i),paint);
      }
    }
    // Each profile ring supplies height, x radius, z radius and the paint of
    // the band above it. Optional x/z offsets allow curved trunks and rigging.
    function loft(cx,cz,rings,n=10,phase=0) {
      const ring=([yy,rx,rz,_unused,ox=0,oz=0],i)=>[cx+ox+rx*Math.cos(phase+TAU*i/n),yy,cz+oz+rz*Math.sin(phase+TAU*i/n)];
      for(let j=0;j<rings.length-1;j++)for(let i=0;i<n;i++){
        quad(ring(rings[j],i+1),ring(rings[j],i),ring(rings[j+1],i),ring(rings[j+1],i+1),rings[j][3],.93+.07*((i*13)%7)/6);
      }
      const last=rings.at(-1),center=[cx+(last[4]||0),last[0],cz+(last[5]||0)];
      if(last[1]>0&&last[2]>0)for(let i=0;i<n;i++)tri(center,ring(last,i+1),ring(last,i),last[3]);
    }
    function bar(a,b,r,paint,n=4){
      const start=new T.Vector3(...a),end=new T.Vector3(...b),axis=end.clone().sub(start).normalize();
      const U=new T.Vector3(0,1,0);if(Math.abs(axis.y)>.95)U.set(1,0,0);
      U.cross(axis).normalize().multiplyScalar(r);
      const V=axis.clone().cross(U);
      const ring=(o,i)=>o.clone().addScaledVector(U,Math.cos(TAU*i/n)).addScaledVector(V,Math.sin(TAU*i/n)).toArray();
      for(let i=0;i<n;i++)quad(ring(start,i),ring(start,i+1),ring(end,i+1),ring(end,i),paint);
    }
    return {tri,quad,panel,box,loft,bar,foliage,canopy,scale,yaw,localToWorld:([a,h,d])=>[x+a*c+d*s,y+h*scale,z-a*s+d*c],surface:id=>{surface=id;}};
  }
  function geometry(bin){
    const geom=new T.BufferGeometry();
    geom.setAttribute('position',new T.Float32BufferAttribute(bin.position,3));
    geom.setAttribute('color',new T.Float32BufferAttribute(bin.color,3));
    if(bin.surface)geom.setAttribute('aSurface',new T.Float32BufferAttribute(bin.surface,4));
    geom.computeVertexNormals();geom.computeBoundingSphere();
    return geom;
  }
  function flush(target,buckets){
    for(const [key,bin] of buckets){
      const tile=new T.Mesh(geometry(bin),material);tile.userData.sceneryBlocker=true;tile.name=target.name+' / '+key;target.add(tile);
    }
  }
  function standalone(label,build){
    const part=new T.Group(), buckets=new Map();part.name=label;
    build(model(0,0,0,0,1,buckets));
    flush(part,buckets);return part;
  }
  function finish(){
    flush(group,bins);
    // Terrain stays tiled. Trees, buildings and monuments have their own bounds
    // so the renderer can omit individual parcels from camera and shadow passes.
    const pieces=parcelParts.filter(bin=>bin.position.length);
    if(pieces.length){
      const vertices=pieces.reduce((total,bin)=>total+bin.position.length/3,0);
      const props=new T.BatchedMesh(pieces.length,vertices,0,material);
      props.sortObjects=false;props.userData.sceneryParcels=true;props.userData.sceneryBlocker=true;
      for(const bin of pieces){
        const g=geometry(bin);props.addInstance(props.addGeometry(g));g.dispose();
      }
      props.computeBoundingSphere();props.name=group.name+' parcels';group.add(props);
    }
    group.userData.landmarks=landmarks;
    return group;
  }
  return {group,place,at,model,standalone,foliage,canopy,finish};
}
