import * as THREE from 'three';
import type { PeopleData } from './data';
import { NB } from './rig';

/*
 * Affichage de la foule : une seule géométrie par niveau de détail. Chaque personne a une ligne dans
 * deux textures (matrices des os, apparence) ; sa silhouette est le mélange de deux corps. Peau, visage,
 * maillots et gilet sont peints au pixel près à partir des coordonnées du corps de référence.
 */

export const MAX_PEOPLE = 700;
const BONE_TEX = NB * 3;
const LOOK_TEX = 8;
const SHAPE_W = 2048;

/** Tenues : 0 short, 1 une-pièce, 2 lycra + short, 3 shorty néoprène, 4 surveillant, 5 boxer de bain. */
export interface Look {
  bodyA: number;
  bodyB: number;
  mix: number;
  skin: THREE.Color;
  hair: THREE.Color;
  suit: THREE.Color;
  suit2: THREE.Color;
  vest: THREE.Color;
  trim: THREE.Color;
  iris: THREE.Color;
  outfit: number;
  /** Pièces visibles (numéros de `parts`). */
  parts: number[];
  beard: number;
  seed: number;
  brow: number;
}

const VERT_HEAD = /* glsl */ `
#define PEOPLE
uniform highp sampler2D uBones;
uniform highp sampler2D uLook;
uniform highp sampler2D uShape;
uniform int uVerts;
in vec3 aRef;
in vec4 aInfo;
in vec4 aBi;
in vec4 aBw;
in vec2 aSlot;
vec3 gPos; vec3 gNor;
vec3 octN(float v){ float a=floor(v/256.0), b=v-a*256.0; vec2 e=(vec2(a,b)-127.0)/127.0; vec3 n=vec3(e,1.0-abs(e.x)-abs(e.y)); if(n.z<0.0) n.xy=(1.0-abs(n.yx))*vec2(n.x>=0.0?1.0:-1.0,n.y>=0.0?1.0:-1.0); return normalize(n); }
vec4 shapeAt(int body){ int i=body*uVerts+gl_VertexID; return texelFetch(uShape, ivec2(i%${SHAPE_W}, i/${SHAPE_W}), 0); }
bool peopleVertex(out vec3 rp){
  int s=int(aSlot.x+0.5);
  vec4 l0=texelFetch(uLook, ivec2(0,s),0), l1=texelFetch(uLook, ivec2(1,s),0), l2=texelFetch(uLook, ivec2(2,s),0), l3=texelFetch(uLook, ivec2(3,s),0);
  int part=int(aInfo.x+0.5);
  if(((int(l3.a+0.5)>>part)&1)==0) return false;
  vec4 a=shapeAt(int(l0.a+0.5)), b=shapeAt(int(l1.a+0.5));
  vec3 p=mix(a.xyz,b.xyz,l2.a); vec3 n=normalize(mix(octN(a.w),octN(b.w),l2.a));
  vec4 r0=vec4(0.0), r1=vec4(0.0), r2=vec4(0.0);
  for(int k=0;k<4;k++){ float w=aBw[k]; if(w<=0.0) continue; int c=int(aBi[k]+0.5)*3; r0+=texelFetch(uBones,ivec2(c,s),0)*w; r1+=texelFetch(uBones,ivec2(c+1,s),0)*w; r2+=texelFetch(uBones,ivec2(c+2,s),0)*w; }
  vec4 h=vec4(p,1.0);
  gPos=vec3(dot(r0,h),dot(r1,h),dot(r2,h));
  gNor=normalize(vec3(dot(r0.xyz,n),dot(r1.xyz,n),dot(r2.xyz,n)));
  rp=aRef; return true;
}
`;

const FRAG_HEAD = /* glsl */ `
flat in vec4 vL0; flat in vec4 vL1; flat in vec4 vL2; flat in vec4 vL3; flat in vec4 vL4; flat in vec4 vL5; flat in vec4 vL6; flat in vec4 vL7;
flat in int vPart; in vec3 vRef; in vec2 vAux; flat in float vWet; in vec3 vWorldP;
float h31(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float n3(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f); return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
float edge(float d){ float w=max(fwidth(d),1e-5); return clamp(d/w+0.5,0.0,1.0); }
`;

/** Peinture : couleur, rugosité et relief selon la pièce et l'endroit du corps. */
const paint = (d: PeopleData) => {
  const f = (x: number) => x.toFixed(5);
  const L = d.land,
    F = d.face;
  return /* glsl */ `
  vec3 P=vRef; float ax=abs(P.x); float rough=0.62; vec3 col=vL0.rgb; float bump=0.0; float isSkin=0.0; float seed=vL6.w;
  float yH=${f(L.hips)}, yN=${f(L.neck)};
  int fit=int(vL4.a+0.5);
  if(vPart==0){
    isSkin=1.0;
    float m=n3(P*38.0+seed)*0.6+n3(P*110.0)*0.4;
    col*=0.93+0.14*m;
    // zones plus rouges : joues, nez, genoux, coudes, mains, pieds
    vec3 e=vec3(ax,P.yz)-vec3(${f(F.eye[0] + 0.012)},${f(F.eye[1] - 0.034)},${f(F.eye[2])});
    float red=exp(-dot(e,e)*1800.0)*0.8+smoothstep(0.35,0.44,ax)*0.45+smoothstep(0.09,0.03,P.y)*0.4+exp(-pow((P.y-0.49)*16.0,2.0))*0.3*step(ax,0.3);
    col=mix(col,col*vec3(1.08,0.78,0.72),clamp(red,0.0,1.0)*0.4);
    // visage
    vec2 q=vec2(ax,P.y);
    if(P.z>${f(F.hc[2] + 0.03)} && P.y>yN+0.03){
      vec2 mo=(vec2(ax,P.y-${f(F.mouth[1])}+ax*ax*2.0))/vec2(0.0255,0.0088);
      float lip=smoothstep(1.12,0.72,length(mo));
      col=mix(col,col*vec3(0.92,0.58,0.56),lip*0.85); rough=mix(rough,0.42,lip);
      col*=1.0-0.55*smoothstep(0.0013,0.0,abs(P.y-${f(F.mouth[1])}+ax*ax*1.2))*step(ax,0.024);
      vec2 b=q-vec2(${f(F.eye[0])},${f(F.eye[1] + 0.0225)});
      float arc=b.y+b.x*b.x*9.0-0.0015;
      float brow=smoothstep(0.0046*(1.0-smoothstep(-0.005,0.022,b.x)*0.65),0.0012,abs(arc))*smoothstep(0.0215,0.017,abs(b.x));
      brow*=0.7+0.5*n3(vec3(P.x*900.0,P.y*260.0,seed));
      col=mix(col,vL1.rgb*0.55,clamp(brow,0.0,1.0)*vL7.y);
      vec2 y=(q-vec2(${f(F.eye[0] + 0.0005)},${f(F.eye[1])}))/vec2(0.0165,0.0078);
      float er=length(y);
      col*=1.0-0.5*smoothstep(1.35,0.95,er);
      col=mix(col,vec3(0.02,0.015,0.012),smoothstep(0.35,0.1,abs(er-1.02))*smoothstep(-0.15,0.35,y.y)*0.85);
    }
    // barbe naissante
    float jaw=smoothstep(${f(F.mouth[1] + 0.022)},${f(F.mouth[1] + 0.004)},P.y-smoothstep(0.03,0.075,ax)*0.05)*smoothstep(${f(L.neck + 0.03)},${f(L.neck + 0.055)},P.y)*smoothstep(${f(F.hc[2] - 0.005)},${f(F.hc[2] + 0.02)},P.z);
    col=mix(col,mix(col*0.55,vL1.rgb*0.5,0.5),jaw*vL7.x*(0.6+0.5*n3(P*900.0)));
    // racines des cheveux sous la coiffure
    // maillots
    float along=dot(vec3(ax,P.yz)-vec3(${L.shoulder.map(f).join(',')}),vec3(0.669,-0.743,0.0));
    bool armZ=ax>0.17+max(0.0,1.36-P.y)*0.33 && P.y>0.75;
    float s=-1.0; vec3 sc=vL2.rgb;
    float torso=armZ?-1.0:P.y;
    float under=max(ax-0.028,0.0);
    if(fit==1){ float leg=P.y-(yH-0.075+under*0.95); float top=min(yN-0.12-P.y+smoothstep(0.045,0.06,ax)*smoothstep(0.125,0.11,ax)*0.4, 1.0); s=armZ?-1.0:min(leg,top); }
    else if(fit==0||fit==5||fit==4){ float hem=fit==5?yH-0.17:yH-0.1; s=armZ?-1.0:min(yH+0.05-P.y,P.y-hem); }
    else if(fit==2){ s=armZ?(0.42-along):min(yN-0.03-P.y+smoothstep(0.05,0.12,ax)*0.2,P.y-(yH-0.12)); if(P.y<yH+0.01&&!armZ) sc=vL3.rgb; else if(armZ||ax>0.13) sc=mix(vL2.rgb,vL3.rgb,step(1.18,P.y)*step(along,0.16)); }
    else { s=armZ?(0.19-along):min(yN-0.02-P.y+smoothstep(0.05,0.12,ax)*0.2,P.y-(yH-0.24)); float side=smoothstep(0.118,0.121,ax+max(0.0,yH-P.y)*0.12); sc=mix(vL2.rgb,vL3.rgb,armZ?0.0:side); }
    if(P.y>yN-0.015) s=-1.0;
    float k=edge(s);
    float hem=smoothstep(0.012,0.010,s)*k;
    sc*=0.92+0.16*n3(P*vec3(60.0,18.0,60.0)); sc=mix(sc,sc*0.72,hem);
    col=mix(col,sc,k); isSkin*=1.0-k; rough=mix(rough,fit==3?0.55:0.5,k);
    rough=mix(rough,0.3,vWet*0.75*(1.0-k*0.4));
  } else if(vPart==1){
    vec2 q=vec2(ax,P.y)-vec2(${f(F.eye[0])},${f(F.eye[1])}); float r=length(q);
    col=mix(vec3(0.72,0.69,0.66),vec3(0.62,0.42,0.38),smoothstep(0.009,0.016,abs(q.x))*0.5);
    vec3 ir=vL6.rgb*(0.7+0.6*n3(vec3(atan(q.y,q.x)*7.0,r*900.0,seed)));
    col=mix(ir*mix(1.0,0.35,smoothstep(0.0046,0.0062,r)),col,smoothstep(0.0058,0.0064,r));
    col=mix(vec3(0.008),col,smoothstep(0.0022,0.0027,r));
    col*=1.0-0.45*smoothstep(-0.001,0.0065,q.y);
    rough=0.08;
  } else if(vPart==2){
    float n=n3(P*vec3(26.0,7.0,26.0)+seed);
    float pat=fract(seed*7.31);
    float st= pat<0.3 ? smoothstep(0.004,0.0,ax>0.0?abs(length(vec2(P.z-${f(L.neckZ + 0.012)},0.0))-0.0)-0.014:1.0) : pat<0.55 ? smoothstep(0.48,0.52,fract(P.y*16.0)) : pat<0.75 ? smoothstep(0.55,0.6,n3(P*vec3(22.0,16.0,22.0)+seed*9.0)) : 0.0;
    col=mix(vL2.rgb,vL3.rgb,st*0.85);
    col*=0.86+0.24*n; col=mix(col,vL3.rgb*0.8,smoothstep(0.036,0.034,abs(P.y-(yH+0.055)))*step(yH+0.027,P.y)*0.9);
    bump=n*0.004+n3(P*vec3(60.0,12.0,60.0))*0.002; rough=mix(0.78,0.42,vWet);
    col*=1.0-0.28*vWet;
  } else if(vPart==3){
    float n=n3(P*vec3(18.0,9.0,18.0)+seed); col=vL2.rgb*(0.88+0.2*n); bump=n*0.005; rough=0.85;
    // bandeau et croix de surveillant
    col=mix(col,vL3.rgb,step(abs(P.y-1.17),0.022));
  } else if(vPart==4){
    float f=vAux.x*0.1275;
    float n=n3(P*70.0);
    float front=step(0.03,P.z-${f(L.neckZ)});
    col=vL4.rgb*(0.93+0.12*n);
    // bordure, fermeture, coutures des panneaux, sangles
    float piping=smoothstep(0.0125,0.0105,f);
    col=mix(col,vec3(0.018,0.02,0.024),piping);
    float zip=front*smoothstep(0.0075,0.0055,ax);
    float seam=smoothstep(0.0035,0.0012,abs(P.y-(yH+0.335)))+smoothstep(0.0035,0.0012,abs(P.y-(yH+0.195)))+(1.0-front)*smoothstep(0.003,0.001,abs(ax-0.055));
    col*=1.0-0.45*clamp(seam,0.0,1.0); bump=-0.004*clamp(seam+zip,0.0,1.0)+n*0.0008;
    col=mix(col,vec3(0.02),zip);
    float belt=max(smoothstep(0.0165,0.0150,abs(P.y-(yH+0.14))),smoothstep(0.0165,0.0150,abs(P.y-(yH+0.25))));
    float web=0.75+0.25*step(0.5,fract(P.y*420.0));
    col=mix(col,vec3(0.022,0.024,0.028)*web*1.4,belt); bump+=belt*0.002;
    // étiquette du loueur sur la poitrine et bande réfléchissante dans le dos
    float tag=front*smoothstep(0.0,0.0012,0.030-abs(P.x-0.075))*smoothstep(0.0,0.0012,0.011-abs(P.y-(yH+0.40)));
    float ref=(1.0-front)*smoothstep(0.013,0.0115,abs(P.y-(yN-0.13)))*smoothstep(0.105,0.103,ax)*step(0.02,f);
    col=mix(col,vL5.rgb,max(ref,tag)); rough=mix(0.72,0.36,vWet*0.8); rough=mix(rough,0.35,ref);
    col*=1.0-0.12*vWet;
  } else if(vPart==5){ col=vec3(0.03,0.032,0.036); rough=0.35; }
  else if(vPart==11){ col=vL3.rgb*(0.9+0.15*n3(P*80.0)); rough=0.8; col=mix(col,vL2.rgb,step(P.y,${f(F.eye[1] + 0.052)})*0.0); }
  else if(vPart==12){ col=vec3(0.012,0.013,0.016); rough=0.12; }
  else {
    // cheveux : mèches le long de la coiffure, racines plus sombres
    float a=vPart==7||vPart==8||vPart==9?vAux.y*70.0:atan(P.x,P.z-${f(F.hc[2])})*16.0;
    float st=n3(vec3(a*2.2,P.y*24.0,seed))*0.55+n3(vec3(a*7.0+P.z*50.0,P.y*36.0,seed+3.0))*0.45;
    if(vPart==10) st=n3(P*170.0+seed)*0.6+n3(P*340.0)*0.4;
    col=vL1.rgb*(0.55+0.85*st);
    col=mix(col,vL1.rgb*1.35,smoothstep(0.62,0.9,st)*0.35);
    bump=st*0.0017; rough=mix(0.6,0.44,vWet); col*=1.0-0.42*vWet;
    if(vPart!=8&&vPart!=9){ float f=vAux.x*0.1275; col=mix(vL0.rgb*0.55+vL1.rgb*0.25,col,smoothstep(0.0,0.004+0.016*st,f)); }
  }
  `;
};

export class Crowd {
  readonly group = new THREE.Group();
  readonly bones = new Float32Array(BONE_TEX * MAX_PEOPLE * 4);
  private boneTex: THREE.DataTexture;
  private lookTex: THREE.DataTexture;
  private lods: { mesh: THREE.Mesh; slot: THREE.InstancedBufferAttribute; n: number }[] = [];
  private shapeTex: THREE.DataTexture[] = [];

  constructor(private d: PeopleData) {
    const tex = (a: Float32Array, w: number, h: number) => {
      const t = new THREE.DataTexture(a, w, h, THREE.RGBAFormat, THREE.FloatType);
      t.needsUpdate = true;
      return t;
    };
    this.boneTex = tex(this.bones, BONE_TEX, MAX_PEOPLE);
    this.lookTex = tex(new Float32Array(LOOK_TEX * MAX_PEOPLE * 4), LOOK_TEX, MAX_PEOPLE);
    const nb = d.bodies.length;
    d.lods.forEach((l) => {
      const rows = Math.ceil((l.verts * nb) / SHAPE_W);
      const s = new Float32Array(SHAPE_W * rows * 4);
      for (let i = 0; i < l.verts * nb; i++) {
        for (let c = 0; c < 3; c++) s[i * 4 + c] = l.pos[i * 3 + c] / d.posScale;
        s[i * 4 + 3] = (l.nor[i * 2] + 127) * 256 + (l.nor[i * 2 + 1] + 127);
      }
      const shape = tex(s, SHAPE_W, rows);
      this.shapeTex.push(shape);
      const g = new THREE.InstancedBufferGeometry();
      g.setIndex(new THREE.BufferAttribute(l.index, 1));
      const ref = new Float32Array(l.verts * 3);
      for (let i = 0; i < l.verts; i++) for (let c = 0; c < 3; c++) ref[i * 3 + c] = l.ref[i * 4 + c] / d.posScale;
      g.setAttribute('position', new THREE.BufferAttribute(ref, 3));
      g.setAttribute('aRef', new THREE.BufferAttribute(ref, 3));
      g.setAttribute('aInfo', new THREE.BufferAttribute(l.info, 4));
      g.setAttribute('aBi', new THREE.BufferAttribute(l.bi, 4));
      g.setAttribute('aBw', new THREE.BufferAttribute(l.bw, 4, true));
      const slot = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PEOPLE * 2), 2);
      slot.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aSlot', slot);
      g.instanceCount = 0;
      const uniforms = { uBones: { value: this.boneTex }, uLook: { value: this.lookTex }, uShape: { value: shape }, uVerts: { value: l.verts } };
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.9 });
      mat.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, uniforms);
        sh.vertexShader = sh.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
${VERT_HEAD}
flat out vec4 vL0; flat out vec4 vL1; flat out vec4 vL2; flat out vec4 vL3; flat out vec4 vL4; flat out vec4 vL5; flat out vec4 vL6; flat out vec4 vL7;
flat out int vPart; out vec3 vRef; out vec2 vAux; flat out float vWet; out vec3 vWorldP;`,
          )
          .replace(
            '#include <beginnormal_vertex>',
            `vec3 rp; if(!peopleVertex(rp)){ gl_Position=vec4(2.0,2.0,2.0,1.0); vPart=-1; return; }
{ int s=int(aSlot.x+0.5); vL0=texelFetch(uLook,ivec2(0,s),0); vL1=texelFetch(uLook,ivec2(1,s),0); vL2=texelFetch(uLook,ivec2(2,s),0); vL3=texelFetch(uLook,ivec2(3,s),0); vL4=texelFetch(uLook,ivec2(4,s),0); vL5=texelFetch(uLook,ivec2(5,s),0); vL6=texelFetch(uLook,ivec2(6,s),0); vL7=texelFetch(uLook,ivec2(7,s),0); }
vPart=int(aInfo.x+0.5); vRef=rp; vAux=vec2(aInfo.y,aInfo.z)/255.0; vWet=aSlot.y; vWorldP=gPos;
vec3 objectNormal=gNor;`,
          )
          .replace('#include <begin_vertex>', 'vec3 transformed=gPos;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', `#include <common>\n${FRAG_HEAD}`)
          .replace('#include <map_fragment>', `${paint(d)}\ndiffuseColor.rgb=col;`)
          .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=rough;')
          .replace(
            '#include <normal_fragment_maps>',
            `{ // relief fin (plis, coutures, mèches) déduit de la hauteur peinte
  vec3 dpx=dFdx(-vViewPosition), dpy=dFdy(-vViewPosition); float hx=dFdx(bump), hy=dFdy(bump);
  vec3 r1=cross(dpy,normal), r2=cross(normal,dpx); float det=dot(dpx,r1); vec3 g=sign(det)*(hx*r1+hy*r2);
  float lim=smoothstep(0.03,0.004,length(dpx)); normal=normalize(abs(det)*normal-g*lim+1e-12); }`,
          )
          .replace(
            '#include <lights_fragment_end>',
            `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
{ // la lumière traverse un peu la peau : passage ombre-lumière plus doux et plus chaud
  float nl=dot(normal,directionalLights[0].direction);
  float t=smoothstep(-0.3,0.08,nl)*smoothstep(0.45,0.05,nl)*isSkin;
  reflectedLight.directDiffuse+=directionalLights[0].color*col*vec3(0.075,0.022,0.012)*t;
}
#endif`,
          );
      };
      const mesh = new THREE.Mesh(g, mat);
      const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
      depth.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, uniforms);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${VERT_HEAD}`).replace('#include <begin_vertex>', `vec3 rp; if(!peopleVertex(rp)){ gl_Position=vec4(2.0,2.0,2.0,1.0); return; }\nvec3 transformed=gPos;`);
      };
      mesh.customDepthMaterial = depth;
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      this.lods.push({ mesh, slot, n: 0 });
    });
  }

  setLook(slot: number, l: Look) {
    const a = this.lookTex.image.data as unknown as Float32Array;
    let mask = 0;
    for (const p of l.parts) mask |= 1 << p;
    const put = (k: number, c: THREE.Color, w: number) => {
      const o = (slot * LOOK_TEX + k) * 4;
      a[o] = c.r;
      a[o + 1] = c.g;
      a[o + 2] = c.b;
      a[o + 3] = w;
    };
    put(0, l.skin, l.bodyA);
    put(1, l.hair, l.bodyB);
    put(2, l.suit, l.mix);
    put(3, l.suit2, mask);
    put(4, l.vest, l.outfit);
    put(5, l.trim, 0);
    put(6, l.iris, l.seed);
    const o = (slot * LOOK_TEX + 7) * 4;
    a[o] = l.beard;
    a[o + 1] = l.brow;
    this.lookTex.needsUpdate = true;
  }

  begin() {
    for (const l of this.lods) l.n = 0;
  }
  /** Affiche la personne de cet emplacement avec ce niveau de détail (matrices déjà écrites). */
  push(slot: number, lod: number, wet: number) {
    const l = this.lods[lod];
    l.slot.array[l.n * 2] = slot;
    l.slot.array[l.n * 2 + 1] = wet;
    l.n++;
  }
  end(used: number) {
    for (const l of this.lods) {
      (l.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = l.n;
      l.mesh.visible = l.n > 0;
      l.slot.clearUpdateRanges();
      l.slot.addUpdateRange(0, l.n * 2);
      l.slot.needsUpdate = true;
    }
    void used;
    this.boneTex.needsUpdate = true;
  }
  get bodyIds() {
    return this.d.bodies.map((b) => b.id);
  }
  dispose() {
    for (const l of this.lods) {
      l.mesh.geometry.dispose();
      (l.mesh.material as THREE.Material).dispose();
      l.mesh.customDepthMaterial?.dispose();
    }
    for (const t of [this.boneTex, this.lookTex, ...this.shapeTex]) t.dispose();
  }
}
