import * as T from 'three';

// Local illumination in metres, evaluated on the actual cabin surfaces. The window
// stations come from the model so that stretching the first three bays also moves
// their pools of light. The closed blind removes light only at the selected window.
export function cabinLight() {
  // Half extents in metres. Crossfade two masks in the existing surface pass.
  const focusA={value:new T.Vector4()},focusB={value:new T.Vector4()},focusMix={value:1}
  let elapsed=.28
  function focus(next:T.Vector4){
    if(next.equals(focusB.value))return
    if(focusMix.value>=.5)focusA.value.copy(focusB.value)
    focusB.value.copy(next)
    elapsed=0
  }
  function advance(dt:number){
    elapsed=Math.min(.28,elapsed+dt)
    const t=elapsed/.28
    focusMix.value=t*t*(3-2*t)
    if(t===1 && !focusA.value.equals(focusB.value))focusA.value.copy(focusB.value)
    return t<1
  }
  const reflectionMap = {value:null as T.Texture|null};
  const active = { value: 0 },
    period = {value:1},
    blind = { value: new T.Vector3() },
    pitch = { value: new T.Vector4() },
    sun = { value: 0 };
  function install(root: T.Object3D, stations: number[], shift = 0) {
    const z = [...new Set(stations)].sort((a, b) => a - b);
    if (z.length !== 15) return;
    pitch.value.set(z[0], z[1] - z[0], z[3], z[4] - z[3]);
    // The wing joint is now outside the liner in both views. Share its paint.
    const seen = new Set<T.Material>();
    root.traverse((obj) => {
      if (!(obj instanceof T.Mesh)) return;
      for (const mat of ([] as T.Material[]).concat(obj.material)) {
        if (!(mat instanceof T.MeshStandardMaterial) || seen.has(mat)) continue;
        seen.add(mat);
        mat.onBeforeCompile = (s) => {
          // The lower window reveal also faces upward. Never paint inspection
          // panels or rivets onto its satin moulding, even at the wing root.
          const wingSkin = { value: /^Pearl[ _]mica[ _]enamel(?:[._]\d+)?$/i.test(mat.name) ? 1 : 0 };
          if(wingSkin.value)s.defines={...s.defines,ATLAS_WING:1}
          if(wingSkin.value && reflectionMap.value){
            s.defines = {...s.defines, ATLAS_ENAMEL:1}
            s.uniforms.atlasSky=reflectionMap
          }
          const reveal = { value: /satin[ _]moulding|brushed[ _]alloy/i.test(mat.name) ? 1 : 0 };
          Object.assign(s.uniforms, { focusA,focusB,focusMix,bankShift:{value:shift},cabinOn: active, period, blind, stations: pitch, highSun: sun, wingSkin, reveal });
          s.vertexShader =
            'varying vec3 cabinP;\n' +
            s.vertexShader.replace(
              '#include <project_vertex>',
              `
           #include <project_vertex>
           vec4 cp=vec4(transformed,1.);
           #ifdef USE_INSTANCING
             cp=instanceMatrix*cp;
           #endif
           cabinP=(modelMatrix*cp).xyz;
         `,
            );
          s.fragmentShader =
            '#ifdef ATLAS_ENAMEL\nuniform sampler2D atlasSky;\n#endif\n'+
            'varying vec3 cabinP; uniform float bankShift,cabinOn,highSun,period,wingSkin,reveal; uniform vec3 blind; uniform vec4 stations;\n' +
            `uniform vec4 focusA,focusB;uniform float focusMix;
             float pool(vec4 area){
               if(area.z<=0.)return 1.;
               vec2 q=abs(cabinP.xz-area.xy)-area.zw;
               float edge=length(max(q,0.));
               return mix(1.035,.48,smoothstep(0.,area.z>2.?1.05:.39,edge));
             }\n`+
            s.fragmentShader.replace(
              '#include <opaque_fragment>',
              `
           float span=max(0.,abs(cabinP.x)-bankShift*(1.-smoothstep(4.,12.,abs(cabinP.x))));
           vec3 worldN=inverseTransformDirection(normal,viewMatrix);
           // Smooth enamel and reflected sky on the upper wing skin.
           #ifdef ATLAS_WING
           if(wingSkin>.5 && span>2.60 && span<18.2 && cabinP.y>-.85 && cabinP.y<2.4 &&
              worldN.y>.08 && diffuseColor.r>.45 && cabinP.z<11.){
             vec3 originalSkin=outgoingLight;
             float t=clamp((span-2.5)/15.,0.,1.);
             float chord=max(1.5,10.8-9.4*t);
             float along=(cabinP.z+5.0-12.8*t)/chord;
             float panel=.5+.5*sin(span*.63+along*1.4);
             vec3 reflection=mix(vec3(.55,.64,.75),vec3(.96,.84,.70),smoothstep(.12,.87,t));
             if(cabinOn>.5){
               float dusk=1.-abs(period-1.);
               float litSide=smoothstep(-1.,1.,cabinP.x);
               vec3 enamel=mix(vec3(.75,.86,1.02),reflection,dusk*(.26+.74*litSide));
               float sheen=pow(1.-abs(dot(normal,normalize(vViewPosition))),4.);
               outgoingLight*=enamel*(.89+.036*panel);
               float edge=1.-smoothstep(.02,.16,abs(along-.09));
               vec3 skyTint=mix(vec3(.31,.44,.62),vec3(.94,.60,.33),dusk*litSide);
               outgoingLight*=mix(vec3(.59,.68,.78),vec3(1.,.98,.95),smoothstep(.03,.64,t));
               outgoingLight+=sheen*mix(enamel,skyTint,.57)*(.11+.14*edge)*mix(1.,.12,step(1.5,period));
             } else outgoingLight*=reflection*(.92+.046*panel);
             #ifdef ATLAS_ENAMEL
               // Broad reflection in painted aluminium. The reflected direction
               // moves with the eye, unlike the wing panel coordinates.
               vec3 ray=reflect(normalize(cabinP-cameraPosition),worldN);
               vec2 skyUV=vec2(.5+atan(ray.z,ray.x)/6.283185,.5+.45*ray.y);
               vec3 clouds=texture2D(atlasSky,skyUV,2.).rgb;
               float grazing=pow(1.-abs(dot(normal,normalize(vViewPosition))),3.);
               float daylight=1.-cabinOn*step(1.5,period);
               vec3 reflectionTint=mix(vec3(.84,.93,1.06),vec3(1.,.81,.63),.5+.5*ray.x);
               outgoingLight*=mix(vec3(.78,.80,.84),reflectionTint,smoothstep(.04,.76,t));
               outgoingLight+=daylight*(.09+.27*grazing)*clouds;
             #endif
             float blend=smoothstep(2.60,3.35,span)*(1.-smoothstep(16.6,18.2,span))
               *smoothstep(.08,.65,worldN.y)*(1.-smoothstep(1.35,2.4,cabinP.y))
               *smoothstep(-.85,-.36,cabinP.y);
             outgoingLight=mix(originalSkin,outgoingLight,blend);
           }
           #endif
           // Open roof daylight: soft occlusion at the sill, deck and seat
           // bases, with warm window-side bounce. No extra shadow passes.
           if(cabinOn<.5 && span<2.44 && cabinP.y>-.025 && cabinP.y<1.66 && abs(cabinP.z)<13.){
             float edge=smoothstep(1.91,2.39,span);
             float deck=1.-smoothstep(.015,.53,cabinP.y);
             float facing=clamp(worldN.x*.5+.5,0.,1.);
             float aisle=smoothstep(.22,1.1,span);
             float lift=smoothstep(-2.3,2.3,cabinP.x);
             float shade=.76+.24*lift-.29*deck*aisle-.20*edge*(1.-lift);
             float z=cabinP.z-.29*cabinP.x;
             float row=min(abs(z-stations.x-stations.y*clamp(floor((z-stations.x)/stations.y+.5),0.,2.)),
                           abs(z-stations.z-stations.w*clamp(floor((z-stations.z)/stations.w+.5),0.,11.)));
             float spill=(1.-smoothstep(.10,.52,row))*smoothstep(-.5,2.2,cabinP.x);
             outgoingLight*=vec3(.96,.96,.99)+vec3(.26,.17,.07)*spill;
             outgoingLight=mix(totalEmissiveRadiance,outgoingLight,shade);
             outgoingLight*=mix(vec3(.90,.95,1.04),vec3(1.07,.98,.91),facing*.45+lift*.55);
           }
           if(cabinOn>.5 && reveal<.5) outgoingLight*=mix(1.,.24,step(1.5,period)*smoothstep(2.46,2.86,span));
           if(cabinOn>.5 && span<mix(2.46,2.86,reveal) && cabinP.y>-.02 && cabinP.y<2.6){
             vec3 p=cabinP;
             float dx=max(0.,2.4+bankShift-abs(p.x));
             // The direct key comes from +X and slightly forward. Port windows
             // admit sky fill, never a second beam from the opposite direction.
             float litSide=smoothstep(-.1,.35,p.x);
             float night=smoothstep(1.,2.,period);
             float dusk=1.-abs(period-1.);
             float slope=mix((10.+4.*highSun)/13.,(3.8+1.2*highSun)/13.,min(1.,period));
             float q=p.z-litSide*(6./13.)*dx;
             float first=stations.x+stations.y*clamp(floor((q-stations.x)/stations.y+.5),0.,2.);
             float other=stations.z+stations.w*clamp(floor((q-stations.z)/stations.w+.5),0.,11.);
             bool suite=abs(q-first)<abs(q-other);
             float bay=suite?first:other;
             float openLight=1.-blind.z*step(abs(bay-blind.y),.1)*step(0.,blind.x*p.x);
             vec2 offset=vec2((q-bay)/(suite?.39:.27), (p.y-1.17+dx*slope)/.31);
             float radius=length(offset);
             float strength=mix(1.,.12,night);
             vec2 diffuseOffset=vec2(offset.x,(p.y-1.17)/.37);
             float bounce=strength*exp(-.29*dot(diffuseOffset,diffuseOffset)-.94*dx)*openLight;
             float beam=litSide*(1.-night)*(1.-smoothstep(.69,1.31+.32*dx,radius))*openLight;
             float facing=clamp(dot(worldN,normalize(vec3(1.,slope,-6./13.))),0.,1.);
             float floorAO=smoothstep(.02,.28,p.y);
             float valance=exp(-abs(p.y-1.69)*13.-dx*4.);
             vec3 ambient=mix(vec3(.33,.31,.31),vec3(.54,.52,.53),floorAO);
             // Grazing light falls away between windows. Ground the rolled
             // lip and the shallow sill with continuous, station-local occlusion.
             float wall=smoothstep(2.24,2.32,span)*(1.-smoothstep(2.43,2.46,span));
             // The reveal contributes exactly zero outside the window band.
             // Skip three powers and two exponentials on seats and flooring.
             float lip=0.;
             if(wall>0.){
               vec2 uv=abs(vec2((p.z-bay+.020)/.29,(p.y-1.175)/.345));
               lip=pow(pow(uv.x,2.38)+pow(uv.y,2.38),.42017);
               float seam=exp(-18.*abs(lip-1.02));
               float sill=exp(-26.*abs(p.y-.769))*(1.-smoothstep(.16,.27,abs(p.z-bay+.02)));
               float wash=1.-smoothstep(.84,2.35,lip);
               ambient*=mix(vec3(1.),mix(vec3(.62,.53,.44),vec3(.96,.92,.87),wash)*(1.-.44*seam-.43*sill),wall);
             }
             vec3 fill=mix(vec3(.55,.66,.82),vec3(.83,.63,.46),litSide*dusk);
             vec3 direct=mix(vec3(.96,.97,.98),vec3(1.,.68,.39),dusk);
             // Reflected cove light falls off toward the aisle. The lower wall
             // loses skylight at the floor joint, independently of sun direction.
             float cove=exp(-4.3*abs(p.y-1.84)-1.9*dx);
             ambient*=1.-.13*wall*(1.-smoothstep(1.05,1.56,lip));
             ambient*=1.-.26*exp(-5.*dx-4.*max(p.y,0.));
             vec3 strip=vec3(1.,.72,.42)*(.77*valance+.43*cove);
             // A softer, cooler return from the port reveal and a narrower
             // direct patch on the sunward upholstery. Keep night emission.
             float revealDepth=smoothstep(2.31,2.41,span);
             ambient*=1.-wall*(.18*revealDepth+.14*smoothstep(.8,1.7,lip));
             bounce*=1.15;
             beam*=1.32;
             // Preserve authored LED emission and real fabric/wood texture.
             // World-cell hash grain on close upholstery used to shimmer in motion.
             outgoingLight=totalEmissiveRadiance+
               max(outgoingLight-totalEmissiveRadiance,vec3(0.))*
               (ambient+fill*bounce+direct*beam*facing+strip);
             outgoingLight+=diffuseColor.rgb*(fill*.22*bounce+strip*(.035+.075*night));
           }
           if(cabinOn<.5 && (focusA.z>0. || focusB.z>0.))
             outgoingLight*=focusMix>=1.?pool(focusB):mix(pool(focusA),pool(focusB),focusMix);
           #include <opaque_fragment>
         `,
            );
        };
        mat.customProgramCacheKey = () => /^Pearl[ _]mica[ _]enamel/i.test(mat.name)?'studio-enamel-73':'studio-daylight-73';
        mat.needsUpdate = true;
      }
    });
  }
  return {
    install,focus,advance,
    shade:()=>1-.42*((focusA.value.z>0?1-focusMix.value:0)+(focusB.value.z>0?focusMix.value:0)),
    reflect(t:T.Texture){reflectionMap.value=t},
    update(seated: boolean, x: number, z: number, closed: number, altitude: number, sky: number) {
      active.value = seated ? 1 : 0;
      blind.value.set(x, z, closed);
      sun.value = altitude;
      period.value = sky;
    },
  };
}
