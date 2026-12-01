// Atlas cells have an extruded border. Use the unwrapped coordinate gradients
// so seams in the repeating stone pattern do not force distant mip levels.
export const wonderAtlasSampler=`
  vec3 wonderSample(sampler2D atlas,vec2 p,float region){
    vec2 tile=vec2(mod(region,4.),1.-floor(region*.25));
    vec2 scale=vec2(.25,.5);
    vec2 uv=(tile+.018+fract(p)*.964)*scale;
    return textureGrad(atlas,uv,dFdx(p)*scale*.964,dFdy(p)*scale*.964).rgb;
  }
`;
