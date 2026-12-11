import * as T from 'three';

// One continuous world for every window. Integrate texture motion before changing
// altitude, otherwise climbing changes the offset of *all* distance already flown.
// Mirrored photo samples repeat every two UV units. 122880 m is an exact multiple
// of the runway markings, mirrored grass and the small repeating terrain texture.
export function advanceScenery(motion: T.Vector4, height: number, metres: number) {
  const above = Math.max(0, height - 1800);
  motion.x = (motion.x + metres) % 122880;
  motion.y = (motion.y + metres / 4100) % 2;
  motion.z = (motion.z + metres / (91000 + above * 5)) % 2;
  motion.w = (motion.w + metres / (18800 + above * 2.3)) % 2;
}

// A shared, mip-filtered noise tile avoids sparkling hash noise on the runway.
function terrainGrain() {
  const pixels = new Uint8Array(64 * 64 * 4);
  let state = 0x4c414e44;
  for (let i = 0; i < pixels.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    pixels[i] = state >>> 24;
  }
  const tile = new T.DataTexture(pixels, 64, 64);
  tile.wrapS = tile.wrapT = T.RepeatWrapping;
  tile.magFilter = T.LinearFilter;
  tile.minFilter = T.LinearMipmapLinearFilter;
  tile.generateMipmaps = tile.needsUpdate = true;
  return tile;
}

export function daylight(wake: () => void, manager: T.LoadingManager) {
  let alive = true;
  const loader = new T.TextureLoader(manager);
  function panorama(name: string) {
    const t = loader.load('/media/daylight-' + name + '.jpg', () => {
      if (alive) wake();
    });
    t.wrapS = T.MirroredRepeatWrapping;
    t.colorSpace = T.SRGBColorSpace;
    return t;
  }
  const field = panorama('airfield'),
    sky = panorama('cruise'),
    grain = terrainGrain();
  const uniforms = {
    field: { value: field },
    sky: { value: sky },
    grain: { value: grain },
    motion: { value: new T.Vector4(0, 0, 0, 0) },
    period: { value: 1 },
    elevation: { value: 500 },
    eye: { value: new T.Vector3() },
    rayBasis: { value: new T.Matrix4() },
    interior: { value: null as T.Texture | null },
    cached: { value: false },
  };
  const geometry = new T.BufferGeometry();
  geometry.setAttribute(
    'position',
    new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
  );
  const material = new T.ShaderMaterial({
    uniforms,
    depthWrite: false,
    depthTest: true,
    fog: false,
    vertexShader: `
      uniform mat4 rayBasis;
      varying vec3 ray;
      void main(){
        ray=(rayBasis*vec4(position.xy,1.,1.)).xyz;
        gl_Position=vec4(position.xy,1.,1.);
      }`,
    fragmentShader: `
      uniform sampler2D field,sky,grain;
      uniform sampler2D interior;
      uniform bool cached;
      uniform float elevation,period;
      uniform vec4 motion;
      uniform vec3 eye;
      varying vec3 ray;
      float stripe(float x,float r){
        float a=max(.001,fwidth(x)*.6);
        return 1.-smoothstep(r-a,r+a,abs(x));
      }
      float lumin(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
      vec3 cloudDeck(vec3 d,float h){
        // The source horizon is 51% down the plate. Use continuous direction
        // cosines across the nose and tail, with no left/right sign switch.
        float v=.49+.88*h;
        vec3 air=texture2D(sky,vec2(.50-.39*d.x+.12*d.z,v)).rgb;
        air=mix(air,vec3(.038,.132,.31),smoothstep(.43,1.34,h));
        if(h>0.){
          // Soft high cloud texture remains mobile even when a wing hides the
          // lower cloud deck. The sampled band is entirely above the airfield.
          vec3 veil=texture2D(field,vec2(.48+.41*d.z-motion.z,.62+.33*d.y)).rgb;
          return air+(veil-vec3(lumin(veil))*.62)*.11*smoothstep(0.,.11,h);
        }
        float along=.43*d.z-.10*d.x;
        vec3 farBank=texture2D(sky,vec2(.51+along-motion.z+eye.z*.000009,v)).rgb;
        // A thin atmospheric veil reduces far-bank contrast at the horizon.
        // Near clouds keep the source resolution and their independent drift.
        float aerial=1.-smoothstep(.012,.19,abs(h));
        farBank=mix(farBank,vec3(.62,.70,.80),.12*aerial);
        air=mix(air,farBank,smoothstep(.002,.037,-h));
        // Two distinct banks. The brighter crests of the closer layer overlap
        // the distant layer first. Keep the full source detail on both sides.
        float nearU=.46+along-motion.w+eye.z*.000031+eye.x*.000022;
        vec3 bank=texture2D(sky,vec2(nearU,.465+.78*h)).rgb;
        float crest=clamp((lumin(bank)-.26)*.11,-.022,.033);
        air=mix(air,bank,smoothstep(.065,.156,-h+crest));
        if(h<-.40){
          // At steep downward angles continue into a deeper, softer bank
          // instead of stretching the bottom row of the photo to the nadir.
          vec3 below=texture2D(sky,vec2(nearU+.34+.19*d.x,.055+.28*smoothstep(.4,1.5,-h))).rgb;
          air=mix(air,below,smoothstep(.40,.56,-h));
        }
        return air;
      }
      vec3 terrain(vec2 p,float range,out float lights){
        vec3 broad=texture2D(grain,p/30720.).rgb;
        vec3 detail=texture2D(grain,p/240.).rgb;
        // Only the grass strip is sampled here. The terminal has its own depth.
        float across=abs(fract(p.x/340.+.07*detail.g)*2.-1.);
        vec3 grass=texture2D(field,vec2(p.y/480.,.14+.121*across)).rgb;
        vec3 land=grass*mix(vec3(.52,.78,.64),vec3(1.15,.99,.78),broad.r);
        land=mix(land,vec3(.050,.103,.065),.53*smoothstep(.41,.71,broad.b+.12*detail.r));
        lights=smoothstep(.75,.93,detail.g)*smoothstep(.58,.84,broad.g)*.21;
        float width=abs(p.x);
        if(width<26. && range<3200. && elevation<360.){
          float dash=mod(p.y+15.,30.)-15.;
          float seam=stripe(mod(p.y+3.,6.)-3.,.014);
          float rubber=1.-smoothstep(.3,3.6,abs(width-3.));
          vec3 asphalt=vec3(.122,.118,.117)*(.83+.28*detail.b-.24*rubber-.12*seam);
          float paint=max(stripe(width-20.,.10),stripe(width,.23)*stripe(dash,7.));
          asphalt=mix(asphalt,vec3(.72,.69,.61),paint*(.72+.20*detail.r));
          float runway=(1.-smoothstep(22.,23.,width))*(1.-smoothstep(1500.,3200.,range))
                       *(1.-smoothstep(170.,360.,elevation));
          land=mix(land,asphalt,runway);
          lights=mix(lights,stripe(width-21.,.19)*stripe(dash,.22),runway);
        }
        return land;
      }
      vec3 litSky(vec3 d){
        // Earth curvature depresses the visible horizon by about 3.3° at cruise.
        float h=asin(clamp(d.y,-1.,1.))+sqrt(2.*elevation/6371000.);
        float high=smoothstep(410.,3200.,elevation);
        float sunward=smoothstep(-.55,.96,dot(d,vec3(.908,0.,-.419)));
        float rim=exp(-abs(h)*8.);
        // The higher bank rises a few degrees above the geometric horizon at
        // cruise. Keep the runway projection and its horizon unchanged.
        vec3 air=cloudDeck(d,h-.079*high),c=air;
        float lights=0.;
        if(high<1.){
          // Project the terminal on the far edge of the airfield, not on the
          // ground. Its angular displacement stays slower than the grass.
          float level=1.-smoothstep(45.,430.,elevation);
          float v=.296+1.14*(d.y+(elevation+eye.y)/1500.);
          vec3 fieldView=texture2D(field,vec2(.62+.43*d.z-.085*d.x-motion.y+eye.z/4100.,v)).rgb;
          float terminal=level*(1.-smoothstep(.50,.90,v));
          vec3 haze=mix(vec3(.44,.52,.59),vec3(.87,.57,.35),sunward);
          vec3 distant=mix(air,haze,1.-smoothstep(.008,.096,h));
          vec3 surface=mix(distant,fieldView,terminal);
          lights=terminal*(1.-smoothstep(.32,.43,v))*smoothstep(.28,.56,fieldView.r)*.4;
          if(d.y<-.00005){
            float t=(eye.y+3.4+elevation)/(-d.y);
            float range=t*length(d.xz);
            float limit=mix(1520.,18000.,1.-level);
            float visibility=1.-smoothstep(limit*.82,limit,range);
            if(visibility>0.){
              float lamps;
              vec3 ground=terrain(eye.xz+t*d.xz-vec2(0.,motion.x),range,lamps);
              ground=mix(ground,haze,.72*smoothstep(0.,limit,range)*(1.-.9*level));
              surface=mix(surface,ground,visibility);
              lights=mix(lights,lamps,visibility);
            }
          }
          c=mix(surface,air,high);
          lights*=1.-high;
        }
        float l=lumin(c);
        // Day removes the baked orange cast but retains local contrast. Only
        // the sunward side receives amber grazing light. Cabin LEDs stay warm.
        float skyWeight=smoothstep(-.055,.15,h);
        vec3 daylight=mix(vec3(.97,1.03,1.10),vec3(.41,.81,1.35),skyWeight);
        vec3 day=mix(c,daylight*l,.68)*1.12;
        vec3 dusk=mix(mix(c,l*vec3(.80,.90,1.18),.44),c*vec3(1.05,.95,.85),sunward);
        // Amber near the low sun, cool violet in the opposite cloud shadows.
        float band=1.-smoothstep(.015,.26,abs(h));
        dusk*=mix(vec3(.91,.88,1.01),vec3(1.07,.93,.84),sunward);
        dusk+=band*vec3(.048,.015,.009)+rim*sunward*vec3(.081,.023,.005);
        vec3 night=vec3(.002,.005,.015)+l*vec3(.048,.079,.156)+rim*vec3(.009,.012,.024);
        vec3 result=mix(mix(day,dusk,min(1.,period)),night,max(0.,period-1.));
        return result+lights*vec3(1.,.63,.27)*(.04+.44*period);
      }
      void main(){
        vec3 d=normalize(ray);
        vec4 c=cached?texelFetch(interior,ivec2(gl_FragCoord.xy),0):vec4(0.);
        if(c.a<.999)c.rgb+=linearToOutputTexel(vec4(litSky(d),1.)).rgb*(1.-c.a);
        gl_FragColor=vec4(c.rgb,1.);
      }`,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10000;
  function align(camera: T.PerspectiveCamera, texture: T.Texture | null) {
    camera.updateMatrixWorld();
    uniforms.eye.value.copy(camera.position);
    uniforms.rayBasis.value
      .extractRotation(camera.matrixWorld)
      .multiply(camera.projectionMatrixInverse);
    uniforms.interior.value = texture;
    uniforms.cached.value = !!texture;
  }
  return {
    mesh,
    align,
    update(height: number, speed: number, dt: number, period: number) {
      uniforms.period.value = period;
      advanceScenery(uniforms.motion.value, height, speed * dt);
      uniforms.elevation.value = height;
    },
    dispose() {
      alive = false;
      field.dispose();
      sky.dispose();
      grain.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
