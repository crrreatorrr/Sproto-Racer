import * as T from 'three';

export function haloTexture(){
  const n=32,data=new Uint8Array(n*n*4);
  for(let i=0;i<n*n;i++){
    const r=Math.hypot((i%n+.5)/n*2-1,(Math.floor(i/n)+.5)/n*2-1);
    data.set([255,255,255,Math.round(255*Math.pow(Math.max(0,1-r),2.8))],i*4);
  }
  const texture=new T.DataTexture(data,n,n);
  texture.magFilter=T.LinearFilter;texture.minFilter=T.LinearFilter;texture.needsUpdate=true;
  return texture;
}

export function haloMaterial(color){
  return new T.SpriteMaterial({map:haloTexture(),color,transparent:true,depthWrite:false,
    blending:T.AdditiveBlending,toneMapped:false});
}
