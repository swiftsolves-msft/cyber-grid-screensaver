// Shared GLSL. Every surface reads the same lights, ripples and pointer, so a
// passing light or a blast shows on the floor, the tracks and the buildings alike.
export const LIGHTS = 16;
export const RIPPLES = 10;

export const common = /* glsl */`
uniform float uTime;
uniform vec4 uLight[${LIGHTS}];
uniform vec3 uLightColor[${LIGHTS}];
uniform vec4 uRipple[${RIPPLES}];   // x, z, start time, kind
uniform vec3 uPointer;              // x, z, strength
const vec3 HAZE = vec3(.0045,.0105,.022);
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec3 lightAt(vec3 p, vec3 n){
  vec3 c=vec3(0.);
  for(int i=0;i<${LIGHTS};i++){
    vec3 d=uLight[i].xyz-p; float r2=dot(d,d);
    c+=uLightColor[i]*uLight[i].w*(.25+.75*max(dot(n,d)/sqrt(r2+.01),0.))/(1.+r2*1.1+r2*r2*.06);
  }
  return c;
}
vec3 rippleAt(vec2 p){
  vec3 c=vec3(0.);
  for(int i=0;i<${RIPPLES};i++){
    float age=uTime-uRipple[i].z, k=uRipple[i].w;
    if(age<0.||age>2.4) continue;
    float d=distance(p,uRipple[i].xy);
    float rad=k<.5? 8.*(1.-exp(-age*3.2)) : age*11.;
    float w=k<.5? .35+age*.5 : .7;
    float b=exp(-pow((d-rad)/w,2.))*pow(1.-age/2.4,2.);
    vec3 tint=k<.5?vec3(.75,.92,1.3): k<1.5?vec3(1.4,.1,.08): k<2.5?vec3(.1,.42,1.4):vec3(1.2,.75,.1);
    c+=tint*b;
    if(k<.5) c+=tint*exp(-d*d*.35)*exp(-age*7.)*1.6;
  }
  return c;
}
vec3 haze(vec3 c, float dist){ return mix(HAZE,c,exp(-pow(dist*.0135,1.7))); }
`;

export const floor = {
  vertex: /* glsl */`
varying vec3 vP;
void main(){ vP=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`,
  fragment: common + /* glsl */`
varying vec3 vP;
float line(vec2 p, float size, float w){
  vec2 q=p/size, f=fwidth(q), g=abs(fract(q-.5)-.5);
  vec2 l=1.-smoothstep(vec2(w/size),w/size+f*1.4,g);
  l*=clamp(1.1-f*2.2,0.,1.);
  return max(l.x,l.y);
}
void main(){
  vec2 p=vP.xz; float dist=distance(cameraPosition,vP);
  float fine=line(p,2.,.012), bold=line(p,8.,.03);
  vec2 cell=floor(p/2.); float h=hash(cell);
  vec3 c=vec3(.0018,.0032,.0065);
  // A few cells breathe, as if something under the board were working.
  c+=vec3(.003,.012,.022)*smoothstep(.86,1.,h)*(.5+.5*sin(uTime*(.4+h*1.7)+h*40.));
  vec3 grid=vec3(.008,.024,.042)*fine+vec3(.014,.045,.075)*bold;
  // Slow survey sweep out from the centre.
  float sweep=mod(uTime*9.,190.)-10., r=length(p);
  float s=exp(-max(sweep-r,0.)*.22)*step(r,sweep)*exp(-r*.018);
  grid+=vec3(.06,.18,.34)*max(fine,bold)*s*1.6; c+=vec3(.004,.012,.024)*s;
  // Cells under the pointer wake up.
  vec2 cc=(cell+.5)*2.; float pd=distance(cc,uPointer.xy);
  float near=uPointer.z*exp(-pd*pd*.055);
  vec2 inset=abs(p-cc); float pane=1.-smoothstep(.72,.8,max(inset.x,inset.y));
  c+=vec3(.05,.13,.22)*near*pane*(.35+.65*hash(cell+floor(uTime*5.)));
  grid+=vec3(.16,.34,.5)*max(fine,bold)*near;
  vec3 l=lightAt(vP,vec3(0,1,0));
  c+=l*(.075+.6*max(fine,bold*.8));
  vec3 rip=rippleAt(p);
  c+=grid+rip*(.10+.9*max(fine,bold));
  gl_FragColor=vec4(haze(c,dist),1.);
}`,
};

export const track = {
  vertex: /* glsl */`
varying vec3 vP;
void main(){
  vec4 w=vec4(position,1.);
  #ifdef USE_INSTANCING
  w=instanceMatrix*w;
  #endif
  vP=(modelMatrix*w).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`,
  fragment: common + /* glsl */`
varying vec3 vP;
void main(){
  vec3 c=vec3(.022,.072,.105);
  c+=lightAt(vP,vec3(0,1,0))*.75+rippleAt(vP.xz)*.9;
  c+=vec3(.12,.25,.36)*uPointer.z*exp(-pow(distance(vP.xz,uPointer.xy)*.28,2.));
  gl_FragColor=vec4(haze(c,distance(cameraPosition,vP)),1.);
}`,
};

export const block = {
  vertex: common + /* glsl */`
attribute float aSeed;
varying vec3 vP, vN, vL, vSize; varying float vSeed;
void main(){
  vSize=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
  vec4 w=instanceMatrix*vec4(position,1.);
  vec3 base=instanceMatrix[3].xyz;
  // Rooftops lift toward the pointer and jump as a ripple goes by.
  float pull=uPointer.z*exp(-pow(distance(base.xz,uPointer.xy)*.3,2.));
  float jolt=min(dot(rippleAt(base.xz),vec3(.4)),1.);
  w.y+=w.y*pull*.22+step(.02,w.y)*jolt*.35;
  vP=w.xyz; vL=position*vSize; vSeed=aSeed;
  vN=normalize(mat3(instanceMatrix)*(normal/(vSize*vSize)));
  gl_Position=projectionMatrix*viewMatrix*w;
}`,
  fragment: common + /* glsl */`
varying vec3 vP, vN, vL, vSize; varying float vSeed;
void main(){
  vec3 n=normalize(vN), v=normalize(cameraPosition-vP);
  float dist=distance(cameraPosition,vP);
  float top=step(.7,n.y);
  vec3 c=vec3(.0042,.0075,.0125)*(.55+.45*n.y+.35*max(dot(n,normalize(vec3(.5,.3,-.6))),0.));
  c+=vec3(.008,.026,.042)*pow(1.-max(dot(n,v),0.),4.);
  #ifdef DRUM
  float u=atan(vN.z,vN.x)*vSize.x*.5, y=vL.y;
  float tier=fract(y/vSize.y*3.);
  float rim=(1.-smoothstep(.02,.10,tier))*(1.-top);
  c+=vec3(.03,.12,.17)*rim*.8;
  c+=vec3(.025,.085,.125)*top*smoothstep(.40,.47,length(vL.xz)/vSize.x);
  #else
  float u=abs(n.x)>.5?vL.z:vL.x, y=vL.y;
  float wu=abs(n.x)>.5?vSize.z:vSize.x;
  float e=fwidth(y)+.012;
  c+=vec3(.025,.085,.125)*smoothstep(vSize.y-.05-e,vSize.y-.05,y)*(1.-top);
  vec2 q=vSize.xz*.5-abs(vL.xz);
  c+=vec3(.016,.055,.08)*top*(1.-smoothstep(.03,.03+e,min(q.x,q.y)));
  // Rack units with status lamps.
  float big=step(1.8,vSize.x), row=mix(.2,.9,big), col=mix(.15,.7,big);
  vec2 g=vec2((u+wu*.5)/col,y/row), k=floor(g), f=fract(g);
  float on=hash(k+vSeed*91.);
  float blink=step(.35,fract(uTime*(.15+on*1.3)+on*17.));
  float inside=step(.09,(wu*.5-abs(u))/max(wu,.1))*step(y,vSize.y-row*.6);
  float lamp=step(.80-.1*big,on)*blink*step(.3,f.x)*step(f.x,.75)*step(.35,f.y)*step(f.y,.65);
  float far=clamp(1.3-fwidth(g.y)*1.6,0.,1.);
  vec3 tint=on>.985?vec3(1.,.55,.12):on>.97?vec3(1.,.12,.1):vec3(.18,.62,.80);
  c+=tint*lamp*inside*far*(1.-top)*mix(.75,.35,big);
  c*=1.-.35*step(f.y,.10)*(1.-top)*far*inside;
  #endif
  vec3 l=lightAt(vP,n); c+=l*.17;
  vec3 r=rippleAt(vP.xz); c+=r*(.10+.3*top);
  gl_FragColor=vec4(haze(c,dist),1.);
}`,
};

// One instance per straight piece of a trail. aBack is the distance behind the head.
const trailAttributes = /* glsl */`
attribute vec3 aFrom, aTo, aColor; attribute vec2 aBack; attribute vec3 aLook; // tail, decay, width
varying float vBack, vDecay, vAcross; varying vec3 vColor; varying float vWorld;`;
const trailShade = /* glsl */`
varying float vBack, vDecay, vAcross; varying vec3 vColor; varying float vWorld;
float hash1(float n){ return fract(sin(n*91.7)*43758.5); }
float strength(){
  float f=clamp(vBack,0.,1.);
  float a=pow(1.-f,2.1)*step(-.001,vBack);
  a*=step(vDecay*1.15,hash1(floor(vWorld*4.))+.001)*(1.-vDecay*.6);
  return a;
}`;
export const trailCore = {
  vertex: trailAttributes + /* glsl */`
void main(){
  vec3 d=normalize(aTo-aFrom), ref=abs(d.y)>.9?vec3(1,0,0):vec3(0,1,0);
  vec3 s=normalize(cross(d,ref)), u=cross(s,d);
  float t=position.z+.5, back=mix(aBack.x,aBack.y,t);
  vBack=back/aLook.x; vWorld=back; vDecay=aLook.y; vColor=aColor; vAcross=0.;
  float w=aLook.z*(1.-.6*clamp(vBack,0.,1.));
  vec3 p=mix(aFrom,aTo,t)+d*position.z*w+s*position.x*w+u*position.y*w;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`,
  fragment: trailShade + /* glsl */`
uniform float uGain;
void main(){
  float a=strength(); if(a<.004) discard;
  vec3 c=vColor*2.6*a+vec3(1.)*pow(max(1.-vBack*5.,0.),2.)*1.1*(1.-vDecay);
  gl_FragColor=vec4(c*uGain,1.);
}`,
};
export const trailHalo = {
  vertex: trailAttributes + /* glsl */`
void main(){
  vec3 d=normalize(aTo-aFrom); float t=position.z+.5;
  vec3 m=mix(aFrom,aTo,t); vec3 s=normalize(cross(d,cameraPosition-m)+1e-4);
  float back=mix(aBack.x,aBack.y,t);
  vBack=back/aLook.x; vWorld=back; vDecay=aLook.y; vColor=aColor; vAcross=position.x*2.;
  float w=aLook.z*8.*(1.-.5*clamp(vBack,0.,1.));
  gl_Position=projectionMatrix*viewMatrix*vec4(m+s*position.x*w,1.);
}`,
  fragment: trailShade + /* glsl */`
void main(){ float x=1.-abs(vAcross); gl_FragColor=vec4(vColor*strength()*x*x*.42,1.); }`,
};

export const dome = {
  vertex: /* glsl */`
varying vec3 vN,vP,vL;
void main(){ vL=normalize(position); vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz;
  vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragment: /* glsl */`
uniform float uTime,uAlert,uHit; uniform vec3 uHitColor;
varying vec3 vN,vP,vL;
float hexEdge(vec2 p){
  const vec2 s=vec2(1.,1.7320508);
  vec4 c=floor(vec4(p,p-vec2(.5,1.))/s.xyxy)+.5;
  vec4 h=vec4(p-c.xy*s,p-(c.zw+.5)*s);
  vec2 q=abs(dot(h.xy,h.xy)<dot(h.zw,h.zw)?h.xy:h.zw);
  return .5-max(dot(q,s*.5),q.x);
}
void main(){
  float f=pow(1.-abs(dot(normalize(vN),normalize(cameraPosition-vP))),2.6);
  vec2 uv=vec2(atan(vL.z,vL.x)*4.7746,asin(clamp(vL.y,0.,1.))*6.);
  float e=1.-smoothstep(.02,.07,hexEdge(uv));
  float scan=.5+.5*sin(vL.y*14.-uTime*1.4);
  vec3 col=mix(vec3(.10,.38,.95),vec3(1.2,.09,.07),uAlert);
  float flick=mix(1.,.45+.55*step(.4,fract(sin(floor(uTime*18.))*437.5)),uAlert);
  vec3 c=col*(f*.42+e*(.045+.10*scan*f+f*.16))*flick;
  c+=uHitColor*uHit*(e*.8+f*.6);
  gl_FragColor=vec4(c*smoothstep(0.,.10,vL.y),1.);
}`,
};

export const hologram = {
  vertex: /* glsl */`
varying vec3 vN,vP;
void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normalize(mat3(modelMatrix)*normal);
  gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragment: /* glsl */`
uniform float uTime,uAlert,uHit; uniform vec3 uHitColor;
varying vec3 vN,vP;
void main(){
  float f=pow(1.-abs(dot(normalize(vN),normalize(cameraPosition-vP))),1.6);
  vec3 col=mix(vec3(.22,.58,1.15),vec3(1.5,.13,.10),uAlert);
  float scan=.62+.38*sin(vP.y*42.-uTime*5.);
  gl_FragColor=vec4((col*(.30+f*1.1)+uHitColor*uHit*.5)*scan,1.);
}`,
};

export const gate = {
  vertex: /* glsl */`
attribute float aHit; attribute vec3 aTint; varying vec2 vUv; varying float vHit; varying vec3 vTint,vP;
void main(){ vUv=uv; vHit=aHit; vTint=aTint; vec4 w=instanceMatrix*vec4(position,1.); vP=w.xyz;
  gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragment: /* glsl */`
uniform float uTime; varying vec2 vUv; varying float vHit; varying vec3 vTint,vP;
void main(){
  vec2 p=vec2(vUv.x*6.,vUv.y*8.); p.x+=.5*mod(floor(p.y),2.);
  vec2 g=abs(fract(p)-.5); float brick=smoothstep(.40,.47,max(g.x,g.y));
  float sweep=exp(-pow((fract(uTime*.35+vP.x*.13)-vUv.y)*7.,2.));
  float d=distance(vUv,vec2(.5,.08));
  float wave=exp(-pow((d-(1.-vHit)*1.1)*9.,2.))*vHit;
  vec3 c=vec3(.55,.24,.045)*(brick*(.22+.5*sweep)+.035+.06*sweep);
  c+=vTint*(wave*1.5+brick*vHit*.7);
  float fade=exp(-pow(distance(cameraPosition,vP)*.0135,1.7));
  gl_FragColor=vec4(c*fade,1.);
}`,
};

export const sparks = {
  vertex: /* glsl */`
attribute vec3 aVel,aColor; attribute vec2 aLife; uniform float uTime,uScale; varying vec3 vColor;
void main(){
  float t=uTime-aLife.x, k=t/aLife.y;
  if(k<0.||k>1.){ gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=0.; return; }
  vec3 p=position+aVel*(1.-exp(-t*2.4))/2.4; p.y=max(p.y-2.6*t*t,.05);
  vColor=aColor*(1.-k)*(1.-k);
  vec4 m=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*m; gl_PointSize=max(uScale*.10/-m.z,1.3);
}`,
  fragment: /* glsl */`varying vec3 vColor;
void main(){ float d=length(gl_PointCoord-.5); gl_FragColor=vec4(vColor*smoothstep(.5,.1,d)*2.,1.); }`,
};

export const heads = {
  vertex: /* glsl */`
attribute vec3 aColor; uniform float uScale; varying vec3 vColor;
void main(){ vColor=aColor; vec4 m=viewMatrix*vec4(position,1.); gl_Position=projectionMatrix*m;
  gl_PointSize=uScale*1.5/-m.z; }`,
  fragment: /* glsl */`varying vec3 vColor;
void main(){ float d=length(gl_PointCoord-.5)*2.; float g=pow(max(1.-d,0.),3.);
  gl_FragColor=vec4(vColor*g*1.1+vec3(1.)*pow(max(1.-d*3.2,0.),2.)*1.4,1.); }`,
};

export const glyphs = {
  vertex: /* glsl */`
attribute vec3 aSeed; uniform float uTime,uScale; varying float vCell,vA;
void main(){
  vec3 p=position; float life=fract(aSeed.x+uTime*aSeed.y);
  p.y=.4+life*11.; vA=sin(life*3.1416)*.55;
  vCell=floor(mod(aSeed.z*16.+floor(uTime*.8+aSeed.x*9.),16.));
  vec4 m=viewMatrix*vec4(p,1.); vA*=exp(-pow(length(m.xyz)*.017,2.))*smoothstep(8.,20.,-m.z);
  gl_Position=projectionMatrix*m; gl_PointSize=uScale*.40/-m.z;
}`,
  fragment: /* glsl */`uniform sampler2D uMap; varying float vCell,vA;
void main(){ vec2 u=vec2((mod(vCell,4.)+gl_PointCoord.x)/4.,1.-(floor(vCell/4.)+gl_PointCoord.y)/4.);
  gl_FragColor=vec4(vec3(.12,.42,.55)*texture2D(uMap,u).r*vA,1.); }`,
};

export const blast = {
  vertex: hologram.vertex,
  fragment: /* glsl */`uniform float uAge; varying vec3 vN,vP;
void main(){ float f=1.-abs(dot(normalize(vN),normalize(cameraPosition-vP)));
  float k=clamp(uAge,0.,1.);
  gl_FragColor=vec4(vec3(.72,.9,1.25)*(pow(f,2.2)*1.7+exp(-k*12.)*.8)*pow(1.-k,2.),1.); }`,
};

export const sky = {
  vertex: /* glsl */`varying vec3 vD;
void main(){ vD=position; gl_Position=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position.z=gl_Position.w*.99999; }`,
  fragment: /* glsl */`varying vec3 vD;
void main(){ float h=max(normalize(vD).y,0.);
  vec3 c=mix(vec3(.0045,.0105,.022),vec3(.0008,.0012,.004),pow(h,.4));
  gl_FragColor=vec4(c,1.); }`,
};

export const finish = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uKick: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: /* glsl */`
uniform sampler2D tDiffuse; uniform float uTime,uKick; varying vec2 vUv;
void main(){
  vec2 q=vUv-.5; float r=dot(q,q); vec2 o=q*(r*.005+uKick*.0025);
  vec3 c=vec3(texture2D(tDiffuse,vUv+o).r,texture2D(tDiffuse,vUv).g,texture2D(tDiffuse,vUv-o).b);
  c*=1.-r*.85; c=1.-exp(-c*1.7);
  c=mix(c*12.92,1.055*pow(max(c,0.),vec3(1./2.4))-.055,step(.0031308,c));
  float n=fract(sin(dot(gl_FragCoord.xy+fract(uTime)*61.,vec2(12.9898,78.233)))*43758.5453);
  gl_FragColor=vec4(c+(n-.5)*.018,1.);
}`,
};
