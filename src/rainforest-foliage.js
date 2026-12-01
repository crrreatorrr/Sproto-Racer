import * as T from 'three';
import {stageBitmap} from './stage-surfaces.js';

// Three crossed bough photographs give a crown volume from the road and air.
// Large groves are split by world cell for independent frustum culling.
export function addRainforestFoliage(parent, anchors) {
  const map=stageBitmap('forest-crown',true);
  map.wrapS=map.wrapT=T.ClampToEdgeWrapping;
  const material=new T.MeshLambertMaterial({map,vertexColors:true,alphaTest:.36,side:T.DoubleSide});
  material.name='Ceiba sunlit broadleaf canopy';
  const clock={value:0};
  material.onBeforeCompile=shader=>{
    shader.uniforms.canopyTime=clock;
    shader.vertexShader='uniform float canopyTime;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      transformed.x+=.42*sin(position.x*.035+canopyTime*1.18+position.z*.029)*uv.y;
      transformed.z+=.24*cos(position.z*.051+canopyTime*.97)*uv.y;`);
  };
  material.addEventListener('dispose',()=>map.dispose());
  const group=new T.Group(),tiles=new Map();
  group.name='Rainforest broadleaf boughs';parent.add(group);
  const animate=t=>{clock.value=t;};
  for (const {x,y,z,radius:r,height:h,seed,kind} of anchors) {
    const k=Math.floor(x/280)+','+Math.floor(z/280);
    if(!tiles.has(k))tiles.set(k,{position:[],color:[],uv:[],normal:[]});
    const tile=tiles.get(k);
    const count=kind==='understory'||kind==='ridge'?2:3;
    for(let i=0;i<count;i++) {
      const a=seed*2.39+i*Math.PI/count,dx=Math.cos(a),dz=Math.sin(a),sway=.15*Math.sin(seed+i);
      const low=y-h*.74,high=y+h*.81,radius=r*(.92+.055*Math.cos(seed+i));
      const p=(s,t)=>[x+dx*s*radius-dz*(t-.5)*r*sway,t?high:low,z+dz*s*radius+dx*(t-.5)*r*sway];
      const tint=.83+.16*Math.sin(seed*.43+i);
      for(const [s,t] of [[-1,0],[1,0],[1,1],[-1,0],[1,1],[-1,1]]){
        tile.position.push(...p(s,t));tile.uv.push((s+1)/2,t);
        tile.normal.push(dx*.23,.965,dz*.23);
        tile.color.push(tint*.98,tint*(kind==='understory'?.86:1),tint*(.9+.09*Math.sin(seed)));
      }
    }
  }
  for(const [key,tile] of tiles){
    const g=new T.BufferGeometry();
    for(const [name,size] of [['position',3],['uv',2],['color',3],['normal',3]])g.setAttribute(name,new T.Float32BufferAttribute(tile[name],size));
    g.computeBoundingSphere();g.boundingSphere.radius+=.5;
    const mesh=new T.Mesh(g,material);mesh.name='Broadleaf canopy / '+key;mesh.userData.animateScenery=animate;group.add(mesh);
  }
}
