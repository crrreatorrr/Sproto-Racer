// Conservative camera-space depth mask. Only complete cells inside a real,
// opaque, static face can hide scenery. Uncovered cells and clipped faces
// always leave the target visible.
import {Box3,BackSide,FrontSide,Matrix4,Sphere,Vector3} from 'three';

const columns=128, rows=72, cellSize=128;
export const sceneryShadowLayer=29;

export function sceneryOcclusion(track) {
  const bins=new Map(), depth=new Float32Array(columns*rows);
  const previousClip=new Matrix4(),view=new Matrix4(),clip=new Matrix4(),local=new Matrix4(),instance=new Matrix4(),matrix=new Matrix4();
  const tri=Array.from({length:3},()=>new Vector3()),next=tri.map(()=>new Vector3()),quad=[];
  const ab=new Vector3(),ac=new Vector3();
  const eye=new Vector3(),center=new Vector3(),boxCenter=new Vector3(),projected=new Float64Array(8),edges=new Float64Array(12);
  const cells=(v)=>Math.floor(v/cellSize);
  let activeCamera=null,frame=0,scale=1;
  track.updateWorldMatrix(true,false);
  const inverse=track.matrixWorld.clone().invert();

  function addFace(vertices,side){
    const [a,b,c]=vertices;
    if(ab.subVectors(b,a).cross(ac.subVectors(c,a)).lengthSq()<1024)return;
    let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity;
    const v=[];
    for(const point of vertices){
      const x=cells(point.x),z=cells(point.z);
      x0=Math.min(x0,x);x1=Math.max(x1,x);z0=Math.min(z0,z);z1=Math.max(z1,z);
      v.push(point.x,point.y,point.z);
    }
    const face={v,side,stamp:0};
    for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++){
      const key=x+','+z;
      if(!bins.has(key))bins.set(key,[]);
      bins.get(key).push(face);
    }
  }
  function readMesh(mesh){
    const g=mesh.geometry, pos=g.attributes.position, index=g.index;
    const material=mesh.material;
    if(!pos || !material.depthWrite || material.transparent || material.alphaTest || material.alphaMap)return;
    mesh.updateWorldMatrix(true,false);
    local.multiplyMatrices(inverse,mesh.matrixWorld);
    const count=mesh.isBatchedMesh?mesh.instanceCount:mesh.isInstancedMesh?mesh.count:1;
    const range={};
    for(let i=0;i<count;i++){
      let start=g.drawRange.start, end=Math.min(start+g.drawRange.count,index?.count??pos.count);
      matrix.copy(local);
      if(mesh.isBatchedMesh||mesh.isInstancedMesh){
        mesh.getMatrixAt(i,instance);matrix.multiply(instance);
        if(mesh.isBatchedMesh){
          mesh.getGeometryRangeAt(mesh.getGeometryIdAt(i),range);
          start=range.start;end=start+range.count;
        }
      }
      if(matrix.determinant()<=0)continue;
      function triangle(j,out){
        for(let k=0;k<3;k++)out[k].fromBufferAttribute(pos,index?index.getX(j+k):j+k).applyMatrix4(matrix);
      }
      for(let j=start;j+2<end;j+=3){
        triangle(j,tri);
        // A wall or terrain quad has no gap at its shared diagonal. Only join
        // an exact reversed edge. The camera pass also verifies convexity.
        let joined=false;
        if(j+5<end){
          triangle(j+3,next);
          for(let u=0;u<3&&!joined;u++)for(let k=0;k<3;k++){
            if(!tri[u].equals(next[(k+1)%3]) || !tri[(u+1)%3].equals(next[k]))continue;
            quad[0]=tri[u];quad[1]=next[(k+2)%3];quad[2]=tri[(u+1)%3];quad[3]=tri[(u+2)%3];
            addFace(quad,material.side);joined=true;j+=3;break;
          }
        }
        if(!joined)addFace(tri,material.side);
      }
    }
  }
  function visit(object){
    if(!object.visible || object.userData.animateScenery)return;
    if(object.userData.sceneryBlocker)readMesh(object);
    if(object.userData.sceneryParcels)attachBatch(object);
    for(const child of object.children)visit(child);
  }
  visit(track);

  function raster(face){
    const e=clip.elements,v=face.v,p=projected;
    const n=v.length/3;
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity,far=0;
    for(let i=0;i<n;i++){
      const x=v[i*3],y=v[i*3+1],z=v[i*3+2];
      const w=e[3]*x+e[7]*y+e[11]*z+e[15];
      if(w<=activeCamera.near+.02 || w>=activeCamera.far-.02)return;
      const px=(.5+.5*(e[0]*x+e[4]*y+e[8]*z+e[12])/w)*columns;
      const py=(.5+.5*(e[1]*x+e[5]*y+e[9]*z+e[13])/w)*rows;
      p[i*2]=px;p[i*2+1]=py;far=Math.max(far,w);
      x0=Math.min(x0,px);x1=Math.max(x1,px);y0=Math.min(y0,py);y1=Math.max(y1,py);
    }
    x0=Math.max(0,Math.ceil(x0));x1=Math.min(columns-1,Math.floor(x1)-1);
    y0=Math.max(0,Math.ceil(y0));y1=Math.min(rows-1,Math.floor(y1)-1);
    if(x0>x1||y0>y1)return;
    let winding=0;
    for(let i=0;i<n;i++){
      const j=(i+1)%n,k=(i+2)%n;
      const ax=p[2*i],ay=p[2*i+1],bx=p[2*j],by=p[2*j+1];
      const cross=(bx-ax)*(p[2*k+1]-ay)-(by-ay)*(p[2*k]-ax);
      if(!i){
        winding=Math.sign(cross);
        if((face.side===FrontSide&&winding<0)||(face.side===BackSide&&winding>0))return;
      }
      if(cross*winding<.001)return;
      const dx=(ay-by)*winding,dy=(bx-ax)*winding;
      edges[i*3]=dx;edges[i*3+1]=dy;
      // Minimum signed edge distance over the complete cell.
      edges[i*3+2]=Math.min(0,dx)+Math.min(0,dy)-dx*ax-dy*ay;
    }
    far+=.05;
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      const index=y*columns+x;
      if(far>=depth[index])continue;
      let k=0;
      for(;k<n*3;k+=3)if(edges[k]*x+edges[k+1]*y+edges[k+2]<=.001)break;
      if(k===n*3)depth[index]=far;
    }
  }

  function begin(camera){
    const previousCamera=activeCamera;
    activeCamera=camera?.isPerspectiveCamera&&!camera.isArrayCamera?camera:null;
    if(!activeCamera)return;
    view.multiplyMatrices(camera.matrixWorldInverse,track.matrixWorld);
    clip.multiplyMatrices(camera.projectionMatrix,view);
    if(previousCamera===camera&&previousClip.equals(clip))return;
    previousClip.copy(clip);depth.fill(Infinity);frame++;
    scale=view.getMaxScaleOnAxis();
    eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(local.copy(track.matrixWorld).invert());
    const x=cells(eye.x),z=cells(eye.z);
    for(let i=x-1;i<=x+1;i++)for(let j=z-1;j<=z+1;j++){
      const bin=bins.get(i+','+j);
      if(bin)for(const face of bin)if(face.stamp!==frame){face.stamp=frame;raster(face);}
    }
  }

  function hidden(sphere,box){
    if(!activeCamera)return false;
    center.copy(sphere.center).applyMatrix4(view);
    const r=sphere.radius*scale+.03,w=-center.z;
    let near=w-r,far=w+r,l=center.x-r,h=center.x+r,b=center.y-r,t=center.y+r;
    if(box){
      // Intersect two conservative envelopes. A sphere alone greatly
      // overestimates the height of long panels, signs and rows of lamps.
      const e=view.elements,{x,y,z}=box.half;
      boxCenter.copy(box.center).applyMatrix4(view);
      const dx=Math.abs(e[0])*x+Math.abs(e[4])*y+Math.abs(e[8])*z+.03;
      const dy=Math.abs(e[1])*x+Math.abs(e[5])*y+Math.abs(e[9])*z+.03;
      const dz=Math.abs(e[2])*x+Math.abs(e[6])*y+Math.abs(e[10])*z+.03;
      l=Math.max(l,boxCenter.x-dx);h=Math.min(h,boxCenter.x+dx);
      b=Math.max(b,boxCenter.y-dy);t=Math.min(t,boxCenter.y+dy);
      near=Math.max(near,-boxCenter.z-dz);far=Math.min(far,-boxCenter.z+dz);
    }
    if(near<=activeCamera.near)return false;
    const p=activeCamera.projectionMatrix.elements;
    const x0=Math.max(0,Math.floor((1-p[8]+p[0]*l/(l<0?near:far))*columns*.5));
    const x1=Math.min(columns-1,Math.floor((1-p[8]+p[0]*h/(h>0?near:far))*columns*.5));
    const y0=Math.max(0,Math.floor((1-p[9]+p[5]*b/(b<0?near:far))*rows*.5));
    const y1=Math.min(rows-1,Math.floor((1-p[9]+p[5]*t/(t>0?near:far))*rows*.5));
    if(x0>x1||y0>y1)return false;
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)if(depth[y*columns+x]>=near)return false;
    return true;
  }

  function attachBatch(batch){
    const spheres=[],boxes=[],part=new Sphere(),box=new Box3();
    batch.updateWorldMatrix(true,false);
    local.multiplyMatrices(inverse,batch.matrixWorld);
    for(let i=0;i<batch.instanceCount;i++){
      batch.getMatrixAt(i,instance);
      const id=batch.getGeometryIdAt(i);
      matrix.multiplyMatrices(local,instance);
      batch.getBoundingSphereAt(id,part);
      spheres.push(part.clone().applyMatrix4(matrix));
      batch.getBoundingBoxAt(id,box).applyMatrix4(matrix);
      boxes.push({center:box.getCenter(new Vector3()),half:box.getSize(new Vector3()).multiplyScalar(.5)});
    }
    batch.sortObjects=true;
    batch.customSort=(list,camera)=>{
      if(camera!==activeCamera)return;
      let kept=0;
      for(const item of list)if(!hidden(spheres[item.index],boxes[item.index]))list[kept++]=item;
      list.length=kept;
    };
  }
  return {begin,hidden};
}
