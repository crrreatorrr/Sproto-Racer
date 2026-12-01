import {expect,it} from 'vitest';
import {Box3,BoxGeometry,Color,Matrix4,Vector3} from 'three';
import {bakeSceneryCell,sceneryEnclosures} from '../src/scenery-visibility.js';

it('removes only fully enclosed scenery in the solid’s local space',()=>{
  const enclosures=sceneryEnclosures();
  const solid=new Matrix4().makeRotationY(.68).scale(new Vector3(20,10,5)).setPosition(79,5,-81);
  enclosures.add(solid);
  const placed=(x,scale)=>solid.clone().multiply(new Matrix4().makeTranslation(x,0,0))
    .multiply(new Matrix4().makeScale(scale,scale,scale));
  expect(enclosures.contains(solid)).toBe(false);
  expect(enclosures.contains(placed(.1,.3))).toBe(true);
  expect(enclosures.contains(placed(.4,.2))).toBe(false); // Flush paint.
  expect(enclosures.contains(placed(.48,.2))).toBe(false);
  expect(enclosures.contains(placed(.1,.3),new Box3(new Vector3(-2,-2,-2),new Vector3(2,2,2)))).toBe(false);
  const geometry=new BoxGeometry(), color=0x86d5f7;
  const cell=bakeSceneryCell([solid,placed(.1,.3),placed(.48,.2)].map(matrix=>({matrix,color,geometry})),enclosures);
  expect(cell.attributes.position.count).toBe(2*36);
  expect(cell.attributes.color.getX(0)).toBeCloseTo(new Color(color).r);
  geometry.dispose();cell.dispose();
});
