// The same sector indices drive the pavement materials and surrounding landscape.
export const wonderZone=[0,0,1,1,2,3,3,4,4,5,6,6];
export const wonderRoad=[0x444644,0xb97d67,0xae6953,0x7e7d78,0x787c76,0xcab797,0x444956];
export const wonderCurb=[0xb66754,0xbc826b,0xe8cead,0x898c85,0x9a987f,0xc7bb97,0xf4e8d3];

export function wonderPaving(sections){
  const edge=i=>sections[i].end.toFixed(2);
  return `
    float zone=q.y<${edge(1)}?0.:q.y<${edge(3)}?1.:q.y<${edge(4)}?2.:q.y<${edge(6)}?3.:q.y<${edge(8)}?4.:q.y<${edge(9)}?5.:6.;
    vec2 block=zone<.5?vec2(1.24,.94):zone<1.5?vec2(2.79,1.32):zone<2.5?vec2(2.,1.85):zone<3.5?vec2(1.68,.76):zone<4.5?vec2(1.47,1.12):vec2(2.34,1.64);
    vec2 st=q/block;
    float small=1.-smoothstep(.37,1.4,lod);
    if(zone<.5 || (zone>3.5 && zone<4.5)) st+=vec2(roadNoise(q*.77),roadNoise(q*.72+8.))*.29;
    st.x+=.5*mod(floor(st.y),2.);
    vec2 f=fract(st), b=min(f,1.-f);
    float joint=smoothstep(.008,.075,min(b.x,b.y));
    float stone=roadHash(floor(st));
    if(zone<5.5){
      float field=mix(1.,.67+.41*joint,small);
      tar*=field*(.89+.27*stone);
      if(zone>1.5 && zone<2.5 && abs(q.x)>12.6){
        float inlay=smoothstep(.25,.34,abs(sin(q.y*2.15)*cos(q.x*2.35)));
        tar=mix(vec3(.84,.78,.63),vec3(.19,.32,.15),inlay*.69)*field;
      }
    }else if(abs(q.x)>10.65){
      float wave=sin(q.x*1.76+sin(q.y*.90)*1.88);
      float mosaic=smoothstep(-.11,.11,wave);
      tar=mix(vec3(.052,.050,.047),vec3(.74,.68,.54),mosaic);
      tar*=mix(1.,.83+.24*stone,small);
    }
  `;
}
