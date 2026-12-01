import { BufferAttribute } from 'three';

// Scenery palettes are in linear light. Normalized 16-bit channels retain dark
// paint gradients while halving the attribute footprint of these large static tiles.
export function sceneryColors(linear) {
  const values=Uint16Array.from(linear, value => Math.round(Math.max(0,Math.min(1,value))*65535));
  return new BufferAttribute(values,3,true);
}
