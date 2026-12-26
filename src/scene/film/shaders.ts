/* Shaders du rendu « caméra » de la visite. Tout est calculé en lumière linéaire, en mètres. */

export const FULL_VERT = /* glsl */ `
in vec3 position; out vec2 vUv;
void main(){ vUv=position.xy*0.5+0.5; gl_Position=vec4(position.xy,0.0,1.0); }`;

const NOISE = /* glsl */ `
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float s=0.0,a=0.5; mat2 m=mat2(0.8,0.6,-0.6,0.8); for(int i=0;i<6;i++){ s+=a*vn(p); p=m*p*2.03+17.1; a*=0.5; } return s; }
`;

/** Ciel d'été : dégradé, halo du soleil, cumulus de beau temps. v = √(hauteur) pour garder du détail à l'horizon. */
export const SKY_BAKE = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 o; uniform vec3 uSun; uniform int uMode;
${NOISE}
vec3 skyAt(vec3 d){
  float y=max(d.y,0.0); float mu=max(dot(d,uSun),0.0);
  vec3 zen=vec3(0.070,0.170,0.430), mid=vec3(0.200,0.360,0.640), hor=vec3(0.620,0.700,0.760);
  vec3 c=mix(hor,mid,smoothstep(0.0,0.24,y)); c=mix(c,zen,smoothstep(0.14,0.85,y));
  c+=vec3(1.0,0.78,0.50)*(0.10*pow(mu,5.0)+0.30*pow(mu,40.0)+0.9*pow(mu,400.0));
  vec2 p=d.xz/(y+0.10)*0.62;
  float band=smoothstep(0.015,0.12,y);
  float base=fbm(p*1.15+3.7); float det=fbm(p*4.6+9.2);
  float dens=smoothstep(0.52,0.74,base+0.24*(det-0.5));
  vec2 ls=uSun.xz*0.11; float lit=fbm((p+ls)*1.15+3.7)+0.24*(fbm((p+ls)*4.6+9.2)-0.5);
  float shade=clamp(1.0-(lit-0.50)*2.1,0.25,1.0);
  vec3 cl=mix(vec3(0.42,0.47,0.55),vec3(1.12,1.06,0.98),shade); cl+=vec3(1.0,0.85,0.6)*pow(mu,10.0)*0.5*(1.0-dens*0.6);
  float cirrus=smoothstep(0.45,0.9,fbm(vec2(p.x*0.55+p.y*0.3,p.y*2.6)+21.0))*0.28;
  c=mix(c,vec3(0.86,0.90,0.95),cirrus*band);
  c=mix(c,mix(cl,hor*1.02,exp(-y*9.0)*0.75),dens*band*0.94);
  return c;
}
void main(){
  float az=(vUv.x-0.5)*6.2831853; vec3 d;
  if(uMode==0){ float y=vUv.y*vUv.y; float r=sqrt(max(0.0,1.0-y*y)); d=vec3(cos(az)*r,y,sin(az)*r); o=vec4(skyAt(d),1.0); }
  else { // carte d'environnement classique : ciel, soleil (énergie bornée), eau et sable sous l'horizon
    float e=(vUv.y-0.5)*3.14159265; d=vec3(cos(az)*cos(e),sin(e),sin(az)*cos(e));
    vec3 c=skyAt(d); if(d.y<0.0){ c=mix(vec3(0.50,0.58,0.60),vec3(0.10,0.19,0.21),smoothstep(0.0,0.35,-d.y)); }
    o=vec4(c,1.0); }
}`;

const COMMON = /* glsl */ `
precision highp float; precision highp sampler2D;
uniform sampler2D tDepth; uniform mat4 uInvVP; uniform vec3 uCam;
vec3 worldAt(vec2 uv,float d){ vec4 p=uInvVP*vec4(vec3(uv,d)*2.0-1.0,1.0); return p.xyz/p.w; }
`;

export const AO = /* glsl */ `
${COMMON}
in vec2 vUv; out vec4 o; uniform vec2 uPx; uniform float uScale; uniform float uFrame;
void main(){
  float d=texture(tDepth,vUv).r; if(d>=0.99999){ o=vec4(1.0); return; }
  vec3 p=worldAt(vUv,d);
  vec3 r=worldAt(vUv+vec2(uPx.x,0),texture(tDepth,vUv+vec2(uPx.x,0)).r)-p, l=p-worldAt(vUv-vec2(uPx.x,0),texture(tDepth,vUv-vec2(uPx.x,0)).r);
  vec3 u=worldAt(vUv+vec2(0,uPx.y),texture(tDepth,vUv+vec2(0,uPx.y)).r)-p, b=p-worldAt(vUv-vec2(0,uPx.y),texture(tDepth,vUv-vec2(0,uPx.y)).r);
  vec3 dx=dot(r,r)<dot(l,l)?r:l, dy=dot(u,u)<dot(b,b)?u:b; vec3 n=normalize(cross(dx,dy)); if(dot(n,uCam-p)<0.0) n=-n;
  float dist=distance(p,uCam); float R=0.55; float rad=min(R*uScale/dist,0.09);
  if(rad<uPx.y*1.5){ o=vec4(1.0); return; }
  float a0=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))))*6.2831853;
  float occ=0.0; vec2 asp=vec2(uPx.x/uPx.y,1.0);
  for(int i=0;i<12;i++){ float t=(float(i)+0.5)/12.0; float a=a0+float(i)*2.399963; vec2 uv=vUv+vec2(cos(a),sin(a))*rad*sqrt(t)*asp;
    float sd=texture(tDepth,uv).r; vec3 v=worldAt(uv,sd)-p; float vv=dot(v,v); float k=max(0.0,dot(v,n)-0.012*dist*0.1-0.01)/sqrt(vv+1e-5); occ+=k*smoothstep(R*R*2.2,0.0,vv); }
  o=vec4(vec3(clamp(1.0-occ/12.0*1.9,0.0,1.0)),1.0);
}`;

export const AO_BLUR = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D tAO; uniform sampler2D tDepth; uniform vec2 uPx; uniform float uNear;
float lin(float d){ return uNear/max(1e-6,1.0-d); }
void main(){ float c=lin(texture(tDepth,vUv).r), s=0.0, w=0.0;
  for(int y=-2;y<2;y++) for(int x=-2;x<2;x++){ vec2 uv=vUv+(vec2(x,y)+0.5)*uPx; float k=exp(-abs(lin(texture(tDepth,uv).r)-c)/c*40.0)+1e-4; s+=texture(tAO,uv).r*k; w+=k; }
  o=vec4(vec3(s/w),1.0); }`;

/** Scène + eau : relief des vagues, réfraction, absorption, fond éclairé, reflets, soleil, écume, brume. */
export const COMPOSE = /* glsl */ `
${COMMON}
${NOISE}
in vec2 vUv; out vec4 o;
uniform sampler2D tColor,tRefl,tSky,tNorm,tRip,tAO;
uniform mat4 uVP,uReflVP; uniform vec3 uSun,uSunCol,uAbs,uScat,uHaze,uRip; uniform float uTime,uWave,uChop,uPool,uReflOn,uAoOn;
vec3 sky(vec3 d){ return textureLod(tSky,vec2(atan(d.z,d.x)*0.15915494+0.5,sqrt(clamp(d.y,0.0002,1.0))),0.0).rgb; }
// houle courte : direction, longueur, amplitude relative
float wave(vec2 p,out vec2 g){ float h=0.0; g=vec2(0.0);
  #define W(dx,dz,L,A,ph) { float k=6.2831853/L; float f=k*(dx*p.x+dz*p.y)-sqrt(9.8*k)*uTime*0.8+ph; float s=sin(f), c=cos(f); h+=A*s; g+=vec2(dx,dz)*(A*k*c); }
  W(0.83,0.56,11.3,1.0,0.3) W(0.98,-0.17,7.1,0.62,1.9) W(0.45,0.89,4.7,0.40,4.1) W(0.62,-0.78,3.1,0.20,2.2) W(0.99,0.10,2.05,0.12,5.2) W(0.27,0.96,1.37,0.06,0.9)
  g*=uWave; return h*uWave; }
vec3 detail(vec2 p,float dist){
  vec2 a=texture(tNorm,p*0.27+vec2(0.021,0.013)*uTime).xy*2.0-1.0, b=texture(tNorm,p.yx*0.71+vec2(-0.031,0.024)*uTime).yx*2.0-1.0, c=texture(tNorm,p*1.93+vec2(0.05,-0.061)*uTime).xy*2.0-1.0;
  return vec3(a*0.55+b*0.42+c*0.28,0.0); }
float caustic(vec2 p){ p*=1.15; float t=uTime*0.55; float a=vn(p*2.1+vec2(t,-t*0.7)), b=vn(p*2.3-vec2(t*0.8,t)); float c=1.0-abs(a-b)*3.2; return pow(clamp(c,0.0,1.0),5.0); }
void main(){
  float d=texture(tDepth,vUv).r; bool isSky=d>=0.999999;
  vec3 far=worldAt(vUv,0.5); vec3 rd=normalize(far-uCam);
  vec3 wp=isSky?uCam+rd*4000.0:worldAt(vUv,d); float sd=isSky?1e6:distance(wp,uCam);
  vec3 gx=dFdx(wp), gy=dFdy(wp); float flat_=isSky?0.0:smoothstep(0.80,0.93,abs(normalize(cross(gx,gy)+vec3(0.0,1e-9,0.0)).y));
  vec3 col=isSky?sky(rd):texture(tColor,vUv).rgb;
  float ao=uAoOn>0.5?texture(tAO,vUv).r:1.0; if(!isSky) col*=mix(1.0,ao,0.8);
  float dist=min(sd,4000.0);
  if(rd.y<-0.0005 && uCam.y>0.02){
    float t=-uCam.y/rd.y; vec2 g; float h=0.0; vec3 p=uCam+rd*t;
    float amp=smoothstep(260.0,60.0,t);
    if(t<260.0) for(int i=0;i<3;i++){ h=wave(p.xz,g)*amp; t+=clamp((h-p.y)/min(rd.y,-0.12),-1.5,1.5)*0.9; p=uCam+rd*t; }
    if(t<sd && t>0.0){
      wave(p.xz,g); g*=amp;
      vec2 ru=(p.xz-uRip.xy)/uRip.z*0.5+0.5; vec4 rip=(ru.x>0.0&&ru.x<1.0&&ru.y>0.0&&ru.y<1.0)?texture(tRip,ru)*smoothstep(0.0,0.06,min(min(ru.x,1.0-ru.x),min(ru.y,1.0-ru.y))):vec4(0.0);
      vec2 dt=detail(p.xz,t).xy*uChop*(0.65+0.7*vn(p.xz*0.045+uTime*0.03));
      vec2 sl=g+dt+rip.xy; vec3 n=normalize(vec3(-sl.x,1.0,-sl.y));
      vec3 v=-rd; if(dot(n,v)<0.02) n=normalize(n+v*(0.03-dot(n,v)));
      // réfraction : le rayon plie dans l'eau, puis on relit la scène au point atteint
      float vd=isSky?6.0:max(0.0,p.y-wp.y);
      vec3 rf=refract(rd,n,0.752); vec3 q=p+rf*min(vd,2.6)/max(0.25,-rf.y); vec4 cp=uVP*vec4(q,1.0); vec2 u2=cp.xy/cp.w*0.5+0.5;
      { vec2 of=u2-vUv, room=mix(vUv,1.0-vUv,step(0.0,of))-0.001; vec2 kk=room/max(abs(of),1e-6); u2=vUv+of*clamp(min(kk.x,kk.y),0.0,1.0); }
      float d2=texture(tDepth,u2).r; vec3 w2=worldAt(u2,min(d2,0.99999)); if(w2.y>p.y+0.01||distance(w2,uCam)<t-0.02){ u2=vUv; d2=d; w2=isSky?p+rd*8.0:wp; }
      vec3 under=texture(tColor,u2).rgb*mix(1.0,uAoOn>0.5?texture(tAO,u2).r:1.0,0.6); float down=max(0.0,p.y-w2.y); float thick=min(distance(w2,p),30.0);
      if(d2>=0.99999){ under=uScat*2.0; thick=30.0; down=8.0; }
      float ca=caustic(w2.xz+uSun.xz*down*0.8+sl*0.4)*exp(-down*0.55)*smoothstep(0.02,0.35,down); under*=1.0+ca*mix(0.7,1.5,uPool);
      vec3 tr=exp(-uAbs*(thick+down*0.7)); vec3 body=uScat*(0.72+0.28*max(0.0,dot(n,uSun)))*(1.0+0.9*max(0.0,sl.x*uSun.x+sl.y*uSun.z)*3.0);
      vec3 w=under*tr+body*(1.0-exp(-thick*vec3(0.42,0.5,0.55)));
      // reflets
      vec3 R=reflect(rd,n); if(R.y<0.0) R.y=-R.y*0.6; R=normalize(R); vec3 re=sky(R); float hide=0.0;
      if(uReflOn>0.5){ vec4 rp=uReflVP*vec4(p+R*7.0,1.0); vec2 rv=rp.xy/rp.w*0.5+0.5; if(rv.x>0.0&&rv.x<1.0&&rv.y>0.0&&rv.y<1.0){ vec4 rr=texture(tRefl,rv); hide=rr.a; re=mix(re,rr.rgb/max(rr.a,1e-3),rr.a); } }
      float cs=max(dot(n,v),0.0); float F=0.02+0.98*pow(1.0-min(1.0,cs+0.045),5.0); F*=0.93;
      float rough=0.075+0.10*smoothstep(20.0,220.0,t); vec3 H=normalize(v+uSun); float nh=max(dot(n,H),0.0), a2=rough*rough*rough*rough; float D=a2/(3.14159*pow(nh*nh*(a2-1.0)+1.0,2.0));
      float spec=min(D*0.25*(0.02+0.98*pow(1.0-max(dot(v,H),0.0),5.0))/max(cs,0.12),34.0)*max(uSun.y,0.0)*(1.0-hide);
      w=mix(w,re,F)+uSunCol*spec*0.55;
      // écume : ligne de contact des modules et des corps, rivage, éclaboussures
      float nz=fbm(p.xz*5.0+vec2(uTime*0.12,-uTime*0.09)+sl*1.2), nf=vn(p.xz*31.0+sl*6.0);
      float lace=1.0-abs(fbm(p.xz*2.3+sl*0.8+vec2(uTime*0.05))*2.0-1.0); float edge=isSky?0.0:smoothstep(0.10,0.0,distance(wp,p)); float shore=isSky?0.0:smoothstep(0.34+0.18*sin(uTime*0.7+p.x*0.15+p.z*0.11),0.02,vd)*step(0.5,1.0-uPool)*smoothstep(0.55,0.0,distance(wp,p)-0.6)*flat_;
      float foam=clamp(smoothstep(0.80,1.10,lace*0.55+nf*0.25+edge*0.30)*edge*0.45+smoothstep(0.38,0.74,nz+shore*0.35)*shore*0.55+smoothstep(1.02-rip.z*0.50,1.16-rip.z*0.34,lace*0.82+nf*0.30)*min(rip.z*1.5,1.0),0.0,1.0);
      w+=vec3(0.018,0.050,0.052)*min(rip.z,1.0);
      w=mix(w,(uSunCol*0.23*max(0.0,dot(n,uSun))+vec3(0.34,0.40,0.45))*(0.78+0.3*nf),foam*0.80);
      col=w; dist=t;
    }
  }
  float hz=1.0-exp(-pow(dist*0.00125,1.35)); vec3 hc=mix(uHaze,sky(normalize(vec3(rd.x,0.03,rd.z))),0.7); if(!isSky||dist<3999.0) col=mix(col,hc,clamp(hz,0.0,0.92));
  o=vec4(min(col,vec3(60.0)),dist);
}`;

/** Carte des remous autour du point visé : pentes (rg) et écume (b), additionnées. */
export const RIP_VERT = /* glsl */ `
in vec3 position; in vec4 aP; in vec4 aQ; out vec2 vq; out vec4 vP; out vec4 vQ; uniform vec3 uRip;
void main(){ vP=aP; vQ=aQ; vq=position.xy*aP.z; vec2 w=aP.xy+vq; vec2 u=(w-uRip.xy)/uRip.z; gl_Position=vec4(u,0.0,1.0); }`;
export const RIP_FRAG = /* glsl */ `
precision highp float; in vec2 vq; in vec4 vP; in vec4 vQ; out vec4 o;
void main(){ float r=length(vq); vec2 dir=vq/max(r,1e-3); float age=vP.w, amp=vQ.x, foam=vQ.y, life=vQ.z;
  float k=clamp(age/life,0.0,1.0); float front=0.12+age*0.85; float w=0.22+age*0.26; float e=exp(-pow((r-front)/w,2.0))+0.45*exp(-pow((r-front*0.55)/w,2.0));
  float s=sin((r-front)*(15.0-7.0*k))*e*amp*(1.0-k)*(1.0-k);
  float f=foam*smoothstep(vP.z*0.9,vP.z*0.15,r)*pow(1.0-k,1.3)*(0.35+0.65*smoothstep(0.0,0.12,k));
  o=vec4(dir*s,f,1.0); }`;

export const SPRAY_VERT = /* glsl */ `
in vec3 position; in vec4 aP; in vec4 aV; uniform mat4 uVP; uniform vec3 uCam; uniform vec2 uAsp; out vec2 q; out float al; out float vd; out vec2 suv; out float mist;
void main(){ vec4 c=uVP*vec4(aP.xyz,1.0); vec4 c2=uVP*vec4(aP.xyz+aV.xyz*0.022,1.0); vec2 a=c.xy/c.w*uAsp, b=c2.xy/c2.w*uAsp; vec2 dir=b-a; float L=length(dir); dir=L>1e-5?dir/L:vec2(0,1); vec2 nn=vec2(-dir.y,dir.x);
  mist=step(0.09,aP.w); float s=aP.w/c.w*1.9; s=max(s,0.0011); vec2 off=nn*position.x*s+dir*position.y*(s+(1.0-mist)*L*0.5); gl_Position=vec4((a+off)/uAsp*c.w,c.z,c.w); q=position.xy; al=aV.w; vd=c.w; suv=gl_Position.xy/c.w*0.5+0.5; }`;
export const SPRAY_FRAG = /* glsl */ `
precision highp float; in vec2 q; in float al; in float vd; in vec2 suv; in float mist; out vec4 o; uniform sampler2D tDepth; uniform float uNear; uniform vec3 uSunCol;
void main(){ float r=dot(q,q); if(r>1.0) discard; float sd=uNear/max(1e-6,1.0-texture(tDepth,suv).r); float vis=smoothstep(-0.02,0.10+mist*0.3,sd-vd); 
  float a=mix(smoothstep(1.0,0.25,r),pow(1.0-r,2.0)*0.22,mist)*al*vis; o=vec4((uSunCol*0.24+vec3(0.36,0.42,0.48))*(0.85+0.35*(1.0-r)),a); }`;

/** Moitié de résolution : couleur + cercle de confusion pour la profondeur de champ. */
export const DOF_PRE = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D tMain; uniform vec4 uLens; // focus, ouverture, max
float coc(float d){ return clamp((1.0-uLens.x/max(d,0.1))*uLens.y,-uLens.z,uLens.z); }
void main(){ vec4 c=texture(tMain,vUv); o=vec4(min(c.rgb,vec3(14.0)),coc(c.a)); }`;
export const DOF_BLUR = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D tHalf; uniform vec2 uAsp;
void main(){ vec4 c=texture(tHalf,vUv); float R=max(abs(c.a),0.0); float big=0.0; for(int i=0;i<6;i++){ float a=float(i)*1.0472; big=max(big,-texture(tHalf,vUv+vec2(cos(a),sin(a))*uAsp*0.008).a); } R=max(R,big);
  vec3 s=c.rgb; float w=1.0; for(int i=1;i<34;i++){ float t=sqrt(float(i)/33.0); float a=float(i)*2.399963; vec2 uv=vUv+vec2(cos(a),sin(a))*uAsp*R*t; vec4 q=texture(tHalf,uv); float k=(q.a>c.a+0.0006)?clamp(abs(c.a)/max(R*t,1e-5),0.0,1.0):1.0; k=max(k,0.0)*clamp(abs(q.a)/max(R*t,1e-5)+0.05,0.0,1.0); k*=1.0+min(dot(q.rgb,vec3(0.33)),4.0)*0.35; s+=q.rgb*k; w+=k; }
  o=vec4(s/w,R); }`;

/** Objectif : flou de profondeur et léger flou de bougé de la caméra. */
export const LENS = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D tMain,tBlur; uniform vec4 uLens; uniform float uDof,uShutter; uniform mat4 uInvVP,uPrevVP; uniform vec3 uCam;
void main(){ vec4 c=texture(tMain,vUv); vec4 f=uInvVP*vec4(vUv*2.0-1.0,0.0,1.0); vec3 rd=normalize(f.xyz/f.w-uCam); vec4 pp=uPrevVP*vec4(uCam+rd*min(c.a,900.0),1.0); vec2 vel=(vUv-(pp.xy/pp.w*0.5+0.5))*uShutter; float L=length(vel); if(L>0.02) vel*=0.02/L;
  vec3 s=c.rgb; if(L>0.0006){ float w=1.0; for(int i=1;i<7;i++){ vec2 uv=vUv+vel*(float(i)/7.0-0.5); s+=texture(tMain,uv).rgb; w+=1.0; } s/=w; }
  if(uDof>0.5){ vec4 b=texture(tBlur,vUv); float k=clamp((1.0-uLens.x/max(c.a,0.1))*uLens.y,-uLens.z,uLens.z); float m=smoothstep(0.0007,0.0026,max(abs(k),b.a*step(k,0.0)*0.9)); s=mix(s,b.rgb,m); }
  o=vec4(s,1.0); }`;

export const DOWN = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D tSrc; uniform vec2 uPx; uniform float uFirst;
vec3 S(vec2 d){ vec3 c=texture(tSrc,vUv+d*uPx).rgb; if(uFirst>0.5){ float l=max(c.r,max(c.g,c.b)); c*=smoothstep(0.75,2.2,l)/(1.0+l*0.10); } return c; }
void main(){ vec3 c=S(vec2(0))*0.25; c+=(S(vec2(-1,-1))+S(vec2(1,-1))+S(vec2(-1,1))+S(vec2(1,1)))*0.125; c+=(S(vec2(-2,0))+S(vec2(2,0))+S(vec2(0,-2))+S(vec2(0,2)))*0.0625; o=vec4(c,1.0); }`;
export const UP = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D tSrc,tAdd; uniform vec2 uPx;
void main(){ vec3 c=vec3(0.0); for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ float w=(2.0-abs(float(x)))*(2.0-abs(float(y)))/16.0; c+=texture(tSrc,vUv+vec2(x,y)*uPx).rgb*w; } o=vec4(c*0.85+texture(tAdd,vUv).rgb,1.0); }`;

/** Étalonnage : exposition, courbe photographique, ombres légèrement froides, hautes lumières chaudes. */
export const GRADE = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D tMain,tBloom; uniform float uExp,uBloom,uFade;
vec3 curve(vec3 x){ const float A=0.22,B=0.30,C=0.10,D=0.20,E=0.012,F=0.30; return ((x*(A*x+C*B)+D*E)/(x*(A*x+B)+D*F))-E/F; }
void main(){ vec2 c=vUv-0.5; float r2=dot(c,c); vec2 ca=c*r2*0.0022; vec3 h=vec3(texture(tMain,vUv+ca).r,texture(tMain,vUv).g,texture(tMain,vUv-ca).b);
  h+=texture(tBloom,vUv).rgb*uBloom; h*=uExp*(1.0-r2*0.42);
  vec3 x=curve(h*2.0)/curve(vec3(9.0)); x=clamp(x,0.0,1.0); x=pow(x,vec3(1.0/2.2));
  float l=dot(x,vec3(0.2126,0.7152,0.0722)); x=mix(vec3(l),x,1.17-0.24*smoothstep(0.7,1.0,l));
  x+=mix(vec3(-0.004,0.002,0.010),vec3(0.012,0.004,-0.010),smoothstep(0.15,0.8,l)); x=mix(x,x*x*(3.0-2.0*x),0.36);
  o=vec4(clamp(x,0.0,1.0)*uFade,dot(x,vec3(0.299,0.587,0.114))); }`;

/** Lissage des contours (FXAA) et grain de capteur très fin. */
export const FINISH = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D tSrc; uniform vec2 uPx; uniform float uSeed,uGrain;
float L(vec2 d){ return textureLod(tSrc,vUv+d*uPx,0.0).a; }
float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void main(){ float m=L(vec2(0)), nw=L(vec2(-1,-1)), ne=L(vec2(1,-1)), sw=L(vec2(-1,1)), se=L(vec2(1,1)); float lo=min(m,min(min(nw,ne),min(sw,se))), hi=max(m,max(max(nw,ne),max(sw,se)));
  vec3 c=texture(tSrc,vUv).rgb; if(hi-lo>max(0.035,hi*0.09)){ vec2 d=vec2(-((nw+ne)-(sw+se)),((nw+sw)-(ne+se))); float red=max((nw+ne+sw+se)*0.03125,0.0078); float rc=1.0/(min(abs(d.x),abs(d.y))+red); d=clamp(d*rc,-6.0,6.0)*uPx*vec2(1.0,1.0);
    vec3 a=0.5*(texture(tSrc,vUv+d*(1.0/3.0-0.5)).rgb+texture(tSrc,vUv+d*(2.0/3.0-0.5)).rgb); vec3 b=a*0.5+0.25*(texture(tSrc,vUv-d*0.5).rgb+texture(tSrc,vUv+d*0.5).rgb); float lb=dot(b,vec3(0.299,0.587,0.114)); c=(lb<lo||lb>hi)?a:b; }
  float g=h(gl_FragCoord.xy+uSeed*vec2(37.0,91.0))+h(gl_FragCoord.xy*0.5+uSeed*vec2(11.0,53.0))-1.0; float l=dot(c,vec3(0.3,0.6,0.1)); c+=g*uGrain*(0.35+0.65*(1.0-l)*l*4.0); o=vec4(c,1.0); }`;
