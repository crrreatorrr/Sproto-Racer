import {expect,it} from 'vitest';
import {PerspectiveCamera,Scene,Vector3} from 'three';
import {CIRCUITS} from '../src/circuits.js';
import {createTrack} from '../src/track.js';
import {sectorFinishes} from '../src/sector-paving.js';

const sectorPavingCourses=new Set(['track01','track02','track03','track04','track05','track06']);
it.each(CIRCUITS)('maps rail trim and scopes sector paving and animated stations ($id)',course=>{
  const scene=new Scene();
  const track=createTrack(scene,course,{deferVisuals:true});
  track.update(8,1/60);
  track.mountVisuals();
  const road=track.trackGroup.getObjectByName('pavedCircuit');
  const stations=track.trackGroup.children.find(o=>o.name.endsWith(' stations'));
  try{
    const hasSectorPaving=sectorPavingCourses.has(course.id);
    if(!hasSectorPaving){
      expect(sectorFinishes(course.id)).toBeUndefined();
      expect(road.geometry.getAttribute('aSectorPaving')).toBeUndefined();
    }
    expect(stations.children.length).toBeGreaterThanOrEqual(4);
    const rows=course.id==='track09'?7:1;
    const sampledRows=new Set();
    let low=0,high=0,railFaces=0,invalidRail=false;
    for(const tile of track.trackGroup.children.filter(o=>o.name==='pavedCircuit')){
      const paving=tile.geometry.getAttribute('aSectorPaving');
      if(hasSectorPaving)expect(paving.count).toBe(tile.geometry.getAttribute('position').count);
      // At the finish line the U coordinate must keep advancing through the
      // final triangle; wrapping to zero there stretches an entire lap onto it.
      const uv=tile.geometry.getAttribute('aPavement').array;
      for(let i=0;i<uv.length;i+=9){
        if(uv[i+2]!==-2)continue;
        railFaces++;
        const u=[uv[i],uv[i+3],uv[i+6]],v=[uv[i+1],uv[i+4],uv[i+7]];
        const row=Math.floor(v[0]*rows);
        sampledRows.add(row);
        if(v.some(height=>Math.floor(height*rows)!==row))invalidRail=true;
        if(uv[i+5]!==-2||uv[i+8]!==-2||!(Math.max(...u)-Math.min(...u)<1)||
           !(Math.min(...v)>=0&&Math.max(...v)<=1))invalidRail=true;
      }
      if(!hasSectorPaving)continue;
      const values=paving.array;
      for(let i=0;i<values.length;i+=2){
        low=Math.min(low,values[i]);high=Math.max(high,values[i]);
      }
    }
    expect([...sampledRows].sort()).toEqual(Array.from({length:rows},(_,i)=>i));
    expect(railFaces).toBeGreaterThan(100);
    expect(invalidRail).toBe(false);
    if(hasSectorPaving)expect([low,high]).toEqual([-127,127]);
    for(const station of stations.children){
      expect(track.sky.laneAt(station.userData.station)).toBe(-1);
      const pose=track.sample(station.userData.station);
      if(!hasSectorPaving){
        const side=Math.sign(station.position.clone().sub(pose.position).dot(pose.right));
        expect(track.dropAt(station.userData.station,side)).toBeFalsy();
      }
      expect(Math.hypot(station.position.x-pose.position.x,station.position.z-pose.position.z))
        .toBeGreaterThan(pose.width/2+2);
    }
    const head=stations.children[0].children.find(o=>o.children.some(l=>l.isSprite));
    const motion=()=>[...head.quaternion.toArray(),head.position.y];
    track.reset();const start=motion();
    track.setVisualsPerFrame(true);
    track.update(4,1/60);
    expect(motion()).toEqual(start);
    track.drawVisuals();expect(motion()).not.toEqual(start);
    track.reset();expect(motion()).toEqual(start);
    const camera=new PerspectiveCamera(55,1,.1,100);
    const center=head.getWorldPosition(new Vector3());
    const glow=head.children.find(o=>o.isSprite);
    const initialGlow=glow.scale.x;
    camera.position.copy(center);camera.position.z+=15;
    camera.lookAt(camera.position.clone().add(new Vector3(0,0,1)));
    track.update(7,1/60);track.drawVisuals(0,camera);
    expect(head.visible).toBe(false);
    expect(motion()).toEqual(start);
    expect(glow.scale.x).toBe(initialGlow);
    // Turn back between simulation steps: both the head and its halo must snap
    // to the same phase as a continuously visible station.
    camera.lookAt(center);track.drawVisuals(0,camera);
    expect(head.visible).toBe(true);
    const visiblePose=motion(),visibleGlow=glow.scale.x;
    expect(visiblePose).not.toEqual(start);
    expect(visibleGlow).not.toBe(initialGlow);
    track.reset();track.update(7,1/60);track.drawVisuals();
    expect(motion()).toEqual(visiblePose);
    expect(glow.scale.x).toBe(visibleGlow);
    track.reset();
    const landmark=track.trackGroup.getObjectByName(course.id==='track04'?'Mill waterwheel':'Transit Mile shuttle');
    if(course.id==='track04'||course.id==='track06'){
      expect(landmark).toBeTruthy();
      landmark.updateMatrix();const initial=landmark.matrix.clone();
      track.update(5,1/60);track.drawVisuals();landmark.updateMatrix();
      expect(landmark.matrix.equals(initial)).toBe(false);
      track.reset();landmark.updateMatrix();expect(landmark.matrix.equals(initial)).toBe(true);
    }
  }finally{
    track.dispose();
  }
  expect(scene.children).toHaveLength(0);
},15000);
