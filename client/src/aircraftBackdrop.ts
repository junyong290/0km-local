import * as T from 'three';

// World-space horizon and two cloud decks. No camera-relative roll or
// longitude singularity below the aircraft during the cutaway.
export function aircraftBackdrop() {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute([-1,-1,0, 3,-1,0, -1,3,0],3));
  const uniforms = {
    plate: { value: null as T.Texture | null },
    bank: { value: null as T.Texture | null },
    eye: {value:new T.Vector3()},
    travel:{value:0},
    basis: { value: new T.Matrix4() },
    strength: { value: 1 },
  };
  const material = new T.ShaderMaterial({
    uniforms, depthWrite:false, toneMapped:false,
    vertexShader: `
      uniform mat4 basis;
      varying vec3 ray;
      void main(){
        ray=(basis*vec4(position.xy,1.,1.)).xyz;
        gl_Position=vec4(position.xy,1.,1.);
      }`,
    fragmentShader: `
      uniform sampler2D plate;
      uniform sampler2D bank;
      uniform vec3 eye;
      uniform float travel;
      uniform float strength;
      varying vec3 ray;
      void main(){
        vec3 d=normalize(ray);
        vec2 uv=vec2(.5+atan(d.z+.00001,d.x)/3.14159265,.5+clamp(d.y*.62,-.22,.49));
        // atan wraps by two mirrored tiles. Use the short derivative across
        // that meridian so mip selection doesn't draw a line down the clouds.
        vec2 dx=dFdx(uv),dy=dFdy(uv);
        dx.x-=2.*round(dx.x*.5);
        dy.x-=2.*round(dy.x*.5);
        // Take derivatives before branching. Away from the horizon only one
        // layer contributes, so skip the other texture reads at full resolution.
        vec3 sky=vec3(0.);
        if(d.y>-.49)sky=textureGrad(plate,uv,dx,dy).rgb;
        float down=max(.035,-d.y);
        vec2 base=eye.xz+vec2(0.,travel);
        // Project onto two different world planes. A rotated second sample
        // contributes only the luminous tops, with a displaced soft shadow.
        vec2 farUV=vec2(.5,.51)+(base+d.xz*(eye.y+415.)/down)/910.;
        vec2 nearUV=vec2(.33,.37)+mat2(.94,.342,-.342,.94)*
          (base+vec2(travel*.18,0.)+d.xz*(eye.y+155.)/down)/520.;
        vec2 fx=dFdx(farUV),fy=dFdy(farUV),nx=dFdx(nearUV),ny=dFdy(nearUV);
        vec3 deck=vec3(0.);
        if(d.y<-.075){
          vec3 water=textureGrad(bank,farUV,fx,fy).rgb;
          vec3 top=textureGrad(bank,nearUV,nx,ny).rgb;
          float cover=smoothstep(.09,.46,top.r);
          float shade=smoothstep(.12,.45,textureGrad(bank,nearUV+vec2(.017,-.021),nx*8.,ny*8.).r);
          deck=mix(water*(1.-.19*shade),top,cover*.88);
          float haze=1.-smoothstep(.12,.82,down);
          deck=mix(deck,vec3(.46,.37,.42),.32*haze);
        }
        vec3 radiance=mix(sky,deck,smoothstep(.075,.49,-d.y));
        gl_FragColor=vec4(radiance*strength,1.);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new T.Mesh(geometry,material);
  mesh.frustumCulled=false;
  mesh.renderOrder=10000;
  mesh.visible=false;
  const start=performance.now();
  return {
    mesh,
    set(texture:T.Texture,bank:T.Texture){
      bank.wrapS=bank.wrapT=T.MirroredRepeatWrapping;
      bank.colorSpace=T.SRGBColorSpace;bank.anisotropy=4;bank.needsUpdate=true;
      uniforms.bank.value=bank;
      texture.wrapS=T.MirroredRepeatWrapping;
      texture.colorSpace=T.SRGBColorSpace;
      texture.needsUpdate=true;
      uniforms.plate.value=texture;
    },
    align(camera:T.PerspectiveCamera,still:boolean,strength:number,show:boolean){
      mesh.visible=show && !!uniforms.plate.value;
      if(!mesh.visible)return;
      uniforms.eye.value.copy(camera.position);
      uniforms.travel.value=still?0:-(performance.now()-start)*.0011;
      uniforms.basis.value.makeRotationFromQuaternion(camera.quaternion)
        .multiply(camera.projectionMatrixInverse);
      uniforms.strength.value=strength;
    },
    dispose(){uniforms.bank.value?.dispose();uniforms.plate.value?.dispose();geometry.dispose();material.dispose();},
  };
}
