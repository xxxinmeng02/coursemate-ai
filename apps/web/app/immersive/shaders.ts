// GLSL for the moving backgrounds, drawn by stage.ts. Each scene defines scene(uv, p) and MAIN calls it.
// uT time, uM pointer, uD focus depth 0 to 1, uB bass and uE energy of the music, uA the album cover.
// `uF` scales the speed of the cover effects.

const COMMON = `#version 300 es
precision highp float;
uniform vec2 uR,uM; uniform float uT,uD,uB,uE,uF; uniform sampler2D uA; out vec4 o;
float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float h1(float x){return fract(sin(x*127.1)*43758.5453);}
vec2 h2(vec2 p){return vec2(h1(p),h1(p+17.7));}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+1.),f.x),f.y);}
float n3(vec3 p){float z=floor(p.z),f=fract(p.z);f=f*f*(3.-2.*f);
 return mix(n2(p.xy+z*37.13),n2(p.xy+(z+1.)*37.13),f);}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*n2(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=.5;}return s;}
float fbm3(vec3 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*n3(p);p=p*2.03+vec3(1.7,9.2,3.3);a*=.5;}return s;}
vec3 tone(vec3 c){return clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);}
`;

const MAIN = `
void main(){vec2 uv=gl_FragCoord.xy/uR;vec2 p=(gl_FragCoord.xy-.5*uR)/uR.y;
 vec3 c=scene(uv,p);c+=(h1(gl_FragCoord.xy+fract(uT)*61.)-.5)*.018;o=vec4(c,1.);}`;

const WAVES = `
float wave(vec2 p,int n){float a=1.,f=1.,s=0.,w=0.,an=.35;
 for(int i=0;i<n;i++){vec2 d=vec2(sin(an),cos(an));float x=dot(d,p)*f+uT*uF*(.8+.13*float(i));
  float v=exp(sin(x)-1.);p-=d*v*cos(x)*a*.38;s+=v*a;w+=a;a*=.79;f*=1.19;an+=2.399;}
 return s/w;}
`;

const SCENES = {
  // A spiral tower of books among star dust
  spine: COMMON + `
float bx(vec3 p,vec3 b,float r){vec3 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r;}
float gid;vec3 gq;
float map(vec3 p){float sp=.265;p.y+=uT*uF*.035;float id0=floor(p.y/sp);float d=9.;
 for(int i=0;i<2;i++){float id=id0+float(i)-step(fract(p.y/sp),.5);vec3 q=p;q.y-=(id+.5)*sp;
  q.x-=.10*sin(id*.55+uT*.2*uF);q.xz*=rot(id*.36+uT*uF*.16+.25*sin(id*1.7));
  float w=.52+.13*h1(id*1.3);float a=bx(q,vec3(w,.098,.36+.06*h1(id*2.1)),.03);
  float v=bx(q-vec3(.06,0,0),vec3(w,.058,.40),.02);a=max(a,-v+.0);
  float pg=bx(q-vec3(.0,0,0),vec3(w-.05,.056,.33),.015);a=min(a,pg);
  if(a<d){d=a;gid=id;gq=q;}}
 return d;}
vec3 env(vec3 r){vec3 c=vec3(.012,.008,.03);c+=vec3(1.1,.28,.75)*pow(max(dot(r,normalize(vec3(-.7,.5,-.5))),0.),5.);
 c+=vec3(.28,.30,1.5)*pow(max(dot(r,normalize(vec3(.8,.1,-.4))),0.),4.);c+=vec3(1.3,.55,.25)*pow(max(dot(r,normalize(vec3(.5,-.8,-.2))),0.),7.);
 c+=vec3(1.6)*pow(max(dot(r,normalize(vec3(-.2,.9,-.6))),0.),26.);
 c+=vec3(.5,.9,1.)*.35*smoothstep(.55,.9,sin(r.y*9.+r.x*5.));return c;}
vec3 scene(vec2 uv,vec2 p){vec3 ro=vec3(uM.x*.35,uM.y*.2,-mix(3.7,2.7,uD));vec3 rd=normalize(vec3(p-vec2(.0,0.),1.25));
 rd.xy*=rot(.16);ro.xy*=rot(.16);
 vec3 c=mix(vec3(.030,.018,.062),vec3(.012,.010,.022),length(p)*1.1);
 c+=vec3(.20,.10,.42)*exp(-length((p-vec2(-.75,.1))*vec2(1.,1.3))*2.6)*.5+vec3(.45,.10,.28)*exp(-length(p-vec2(.75,-.35))*3.)*.42;
 float t=1.8;bool hit=false;if(abs(p.x)<.52)for(int i=0;i<72;i++){float d=map(ro+rd*t);if(d<.0015){hit=true;break;}t+=d*.75;if(t>6.)break;}
 if(hit){vec3 q=ro+rd*t;vec2 e=vec2(.0015,0);map(q);float id=gid;vec3 lq=gq;
  vec3 n=normalize(vec3(map(q+e.xyy)-map(q-e.xyy),map(q+e.yxy)-map(q-e.yxy),map(q+e.yyx)-map(q-e.yyx)));
  float f=pow(1.-max(dot(n,-rd),0.),2.5);vec3 r1=refract(rd,n,.72);
  float th=dot(n,rd)*2.6+id*.37+lq.x*1.3+uT*.05;vec3 ir=.5+.5*cos(6.283*(th*.35+vec3(.0,.12,.30)))*vec3(1.,.8,1.);
  float page=.75+.25*sin(lq.y*230.);float inner=step(abs(lq.y),.057);
  vec3 g=env(reflect(rd,n))*(.35+f*1.3);
  g+=env(r1+vec3(.12*sin(lq.z*14.),.1*sin(lq.x*11.),0.))*.55*ir*1.5;
  g+=inner*page*mix(vec3(.75,.22,.55),vec3(.24,.28,.95),.5+.5*sin(id*.9))*.13;
  g+=ir*pow(1.-abs(dot(n,rd)),1.4)*.20+vec3(.8,.6,1.)*pow(f,2.)*.5;g*=vec3(.95,.72,1.12);
  c=mix(g*(.72+uB*.9),c,smoothstep(3.2,5.6,t)*.6);}
 c+=vec3(.65,.25,.85)*exp(-abs(p.x-p.y*.16)*7.)*.10*(1.+uB*2.);
 c*=1.-.35*dot(p,p)*.7;return pow(tone(c*1.35),vec3(.88));}`,
  // Fireflies in a forest at night
  forest: COMMON + `
vec3 scene(vec2 uv,vec2 p){float t=uT*uF;vec3 fogc=mix(vec3(.16,.40,.36),vec3(.10,.24,.36),uD);vec2 mo=vec2(.20,.26)-uM*.01;vec3 c=mix(vec3(.02,.07,.085),fogc,smoothstep(.95,.0,length((p-mo)*vec2(.8,1.))));c+=vec3(.62,.85,.72)*exp(-length(p-mo)*5.)*.42;
 float an=atan(p.x-mo.x,mo.y+.28-p.y);
 for(int L=0;L<7;L++){float f=float(L),k=f/6.;float z=mix(7.5,1.35,pow(k,.72));float x=p.x*z+f*17.3+uM.x*(.05+.16*k)+t*.012*k;float id=floor(x);vec3 tc=mix(fogc*.72,vec3(.004,.014,.018),pow(k,.62));
  for(int i=-1;i<=1;i++){float n=id+float(i);float r=h1(n*1.7+f*9.);if(r<.24)continue;float cx=n+.5+(h1(n+f*3.)-.5)*.6;float y=(p.y+.5);float w=(.050+.085*r)*(1.18-.34*y);float bend=(h1(n*2.3+f)-.5)*.32*y+.028*sin(y*5.+n);
   float dx=x-cx-bend*(1.);float fl=.10*exp(-(p.y+.40-.05*k+.02)*13.);float e=abs(dx)-w-fl*w*4.+.012*(n2(vec2(n*7.+dx*3.,p.y*22.))-.5)*1.;float a=smoothstep(.012*(1.+z*.12),-.004,e);
   float rim=smoothstep(w*.35,w,dx*sign(mo.x-p.x))*(.35+.65*n2(vec2(dx*90.,p.y*9.)));c=mix(c,tc+fogc*rim*.42*(1.-k*.35),a);
   float by=.10+.34*h1(n*5.+f);float bd=abs((p.y-by)-abs(dx)*(.42+.4*r)*sign(r-.4)*.6/z*2.)-.010*(1.-abs(dx)*1.1);c=mix(c,tc,smoothstep(.004,-.002,bd+.02*n2(vec2(dx*9.,n)))*smoothstep(.55,.2,abs(dx))*.8);}
  float lf=fbm(vec2(x*2.6,p.y*z*2.2+f*5.)+.03*sin(t*.5+p.x*6.));float top=smoothstep(.0,.30,p.y-.30+.13*k+(lf-.5)*.65);c=mix(c,tc,top*(.35+.6*k));
  float gh=-.30-.155*k+.05*fbm(vec2(x*1.3,f))+.045*pow(n2(vec2(x*26.,f*2.)),2.)*(.4+k);c=mix(c,tc*1.02+fogc*.04*(1.-k),smoothstep(.006,-.006,p.y-gh));
  float mist=fbm(vec2(p.x*1.6+t*.03*(1.+f*.2),p.y*3.2+f*2.));c=mix(c,fogc*1.05,mist*exp(-pow((p.y+.20)*3.1,2.))*.33*(1.-k*.72));}
 float ray=n2(vec2(an*8.+t*.04,1.))*n2(vec2(an*19.-t*.05,5.));c+=vec3(.42,.72,.58)*smoothstep(.22,.8,ray)*exp(-length(p-mo)*1.5)*.34;
 for(int i=0;i<34;i++){float f=float(i);float s=h1(f*3.1);vec2 k=vec2(h1(f)*2.2-1.1,h1(f+5.)*.62-.42)+vec2(.11*sin(t*.23*(1.+s)+f*2.)+.04*sin(t*.7+f),.07*cos(t*.19*(1.+s)+f*3.));k+=uM*.02*s;float d=length(p-k);float bl=pow(.5+.5*sin(t*(.7+s*.8)+f*2.4),2.);
  c+=vec3(.92,1.,.38)*bl*(1.+uE*1.6+uB)*(smoothstep(.0055*(.5+s),0.,d)*1.6+exp(-d*(62.-30.*s))*.34);}
 c*=1.-.28*dot(p,p);return pow(tone(c*1.45),vec3(.90));}`,
  // A lit cabin in falling snow
  cabin: COMMON + `
float pine(vec2 q,float s){q/=s;if(q.y<-.05||q.y>1.05)return 0.;float l=fract(q.y*6.5);float w=(1.-q.y)*.30*(.62+.38*(1.-l))+.018*(n2(q*vec2(46.,30.)+s*90.)-.5);float a=smoothstep(.012,-.012,abs(q.x)-w);return max(a,step(abs(q.x),.025)*step(q.y,.06));}
float gnd(float x,float f){return .09*sin(x*(1.4+f*.5)+f*2.1)+.05*sin(x*2.9+f*4.);}
vec3 scene(vec2 uv,vec2 p){float t=uT*uF;vec3 c=mix(vec3(.20,.27,.50),vec3(.030,.055,.17),smoothstep(-.12,.5,p.y));c=mix(c,c*vec3(.62,.70,.92),uD);
 vec2 g=p*70.;vec2 id=floor(g);float s=h1(id);c+=smoothstep(.15*fract(s*91.)+.05,0.,length(fract(g)-.5-(h2(id)-.5)*.6))*step(.90,s)*(.5+.5*sin(uT+s*90.))*.8;
 vec2 mp=p-vec2(.10,.33);c+=vec3(.75,.82,1.)*exp(-length(mp)*5.)*.34;c=mix(c,vec3(1.,.97,.88)*(.93-.16*fbm(mp*24.)),smoothstep(.053,.050,length(mp)));
 vec2 cb=vec2(.30,-.205)+uM*vec2(-.012,0.);
 for(int L=0;L<4;L++){float f=float(L),k=f/3.;float x=p.x+uM.x*-.012*(f+1.);float h=mix(.075,-.31,k)+gnd(x+f*3.,f)*(.55+.25*k);
  float sp=mix(13.,4.4,k);float X=x*sp+f*7.;for(int i=-1;i<=1;i++){float n=floor(X)+float(i);float r=h1(n+f*11.);if(r<.20+.14*f)continue;float cx=(n+.5+(r-.5)*.7-f*7.)/sp;if(L==2&&abs(cx-cb.x)<.21)continue;if(L==3&&(cx>-.60&&cx<.68))continue;
   float hy=mix(.075,-.31,k)+gnd(cx+f*3.,f)*(.55+.25*k)-.01;float sz=mix(.10,.44,k)*(.62+.6*fract(r*17.));vec2 q=vec2(x-cx-.004*sin(t*.7+n)*max(0.,p.y-hy)*4.,p.y-hy);float a=pine(q,sz);
   vec2 u=q/sz;float sn=smoothstep(.42,.90,fract(u.y*6.5)+.35*(n2(u*30.+n)-.5))*smoothstep(.0,.03,.31*(1.-u.y)-abs(u.x));sn=max(sn*.0,smoothstep(.50,.08,fract(u.y*6.5)+.5*(n2(u*28.+n)-.5)));
   vec3 tc=mix(mix(vec3(.17,.25,.44),vec3(.020,.050,.095),k),mix(vec3(.36,.46,.68),vec3(.40,.52,.78),k),sn*(.38+.34*smoothstep(-.1,.1,-u.x)));c=mix(c,tc,a);}
  float d=h-p.y;float a=smoothstep(.0025,-.0025,-d);vec3 sc=mix(vec3(.34,.44,.68),vec3(.52,.62,.88),exp(-max(d,0.)*(9.-3.*k)));sc*=mix(.92,.74,k)+.10*fbm(vec2(x*4.,p.y*11.)+f);sc+=step(.985,h1(floor(p*420.)))*.18*(.5+.5*sin(t*2.+p.x*90.));c=mix(c,sc,a);
  if(L==2){vec2 q=p-cb;vec2 b=abs(q-vec2(0.,.045));float wall=step(b.x,.105)*step(b.y,.050);vec3 wd=vec3(.13,.085,.10)*(.7+.5*step(.12,fract(q.y*62.)));c=mix(c,wd,wall);
   float rf=.172-abs(q.x)*.62;float roof=step(q.y,rf)*step(.088-.0,q.y+.0)*step(abs(q.x),.135);float gab=step(q.y,rf-.02)*step(.09,q.y);c=mix(c,vec3(.10,.07,.09),gab);float top=smoothstep(.0,.003,q.y-(rf-.028))*smoothstep(.003,.0,q.y-rf-.004)*step(abs(q.x),.142);c=mix(c,vec3(.74,.82,1.),top);
   float ch=step(abs(q.x-.055),.013)*step(.10,q.y)*step(q.y,.196);c=mix(c,vec3(.14,.09,.10),ch);c=mix(c,vec3(.75,.83,1.),step(abs(q.x-.055),.017)*step(abs(q.y-.199),.005));
   float fk=.90+.06*sin(t*7.)+.05*sin(t*11.3)+uB*.4;for(int i=0;i<2;i++){vec2 w=abs(q-vec2(-.052+.0*float(i)+float(i)*.108,.047));float wi=step(w.x,.021)*step(w.y,.022);float br=step(.0022,w.x)*step(.0022,w.y);c=mix(c,vec3(1.25,.76,.32)*fk*(br*.85+.15),wi);}
   vec2 dr=abs(q-vec2(.002,.028));c=mix(c,vec3(.24,.12,.08),step(dr.x,.018)*step(dr.y,.034));vec2 at=abs(q-vec2(0.,.122));c=mix(c,vec3(1.2,.72,.30)*fk,smoothstep(.013,.011,length(q-vec2(0.,.117))));
   c+=vec3(1.,.52,.18)*fk*(exp(-length((q-vec2(-.052,.03))*vec2(1.,1.3))*15.)+exp(-length((q-vec2(.056,.03))*vec2(1.,1.3))*15.))*.30;
   vec2 sm=q-vec2(.055,.20);float yy=max(sm.y,0.);float wx=sm.x-.05*yy*3.-.035*sin(yy*13.-t*.9)*smoothstep(0.,.12,yy);float smk=smoothstep(.012+yy*.16,0.,abs(wx))*step(0.,sm.y)*exp(-yy*5.5)*(.4+.9*fbm(vec2(sm.x*22.,sm.y*15.-t*.7)));c=mix(c,vec3(.62,.68,.88),smk*.55);}}
 for(int L=0;L<6;L++){float f=float(L);float z=mix(17.,3.4,f/5.);vec2 q=p*z+vec2(t*.22+.5*sin(t*.23+f)+f*4.,t*(.72+.07*f))+f*3.;vec2 i2=floor(q);vec2 r=h2(i2+f*5.);float d=length(fract(q)-.5-(r-.5)*.62-.09*vec2(sin(t+r.x*20.),0.));float R=.055+.055*r.y;c+=vec3(.86,.91,1.)*smoothstep(R,R*mix(.55,.05,f/5.),d)*step(r.x,.72+uE*.3)*mix(.55,.42,f/5.);}
 c*=1.-.25*dot(p,p);return pow(clamp(c*1.10,0.,1.),vec3(.95));}`,
  // A city across the river at night
  city: COMMON + `
vec3 sk(vec2 q){vec3 c=mix(vec3(.98,.42,.34),vec3(.42,.22,.50),smoothstep(0.,.20,q.y));c=mix(c,vec3(.065,.085,.26),smoothstep(.10,.58,q.y));c=mix(c,c*vec3(.22,.30,.60)+vec3(.01,.01,.035),uD*.85);
 float f=fbm(vec2(q.x*1.6+uT*uF*.008,q.y*7.));c=mix(c,mix(vec3(1.,.50,.44),vec3(.16,.14,.32),uD),smoothstep(.48,.78,f)*.42*smoothstep(.6,.1,q.y));vec2 g=q*66.;vec2 id=floor(g);float s=h1(id);c+=smoothstep(.14,0.,length(fract(g)-.5-(h2(id)-.5)*.6))*step(.93,s)*smoothstep(.2,.5,q.y)*(.4+.6*uD);return c;}
vec3 town(vec2 q){float t=uT*uF;vec3 c=sk(q);
 for(int L=0;L<4;L++){float f=float(L),k=f/3.;float x=q.x*mix(1.25,1.,k)+uM.x*.018*(f+1.)+f*3.31;float n=mix(23.,8.5,k);float X=x*n;float id=floor(X);float r=h1(id+f*19.),r2=h1(id*1.7+f*7.);float u=fract(X)-.5;
  float qc=((id+.5)/n-f*3.31-uM.x*.018*(f+1.))/mix(1.25,1.,k);float env=.55+.55*exp(-pow((qc-.20)*2.3,2.));float h=(mix(.23,.13,k)+mix(.26,.23,k)*r*r)*env;float w=.5-.10*r2;float tier=h-(r2>.55?.035:.0)*step(.26,abs(u))-(r2>.8?.03:0.)*step(.14,abs(u));float in1=step(abs(u),w)*step(q.y,tier);
  float an=step(abs(u),.018)*step(q.y,h+.055*step(.62,r))*step(.62,r);vec3 bc=mix(mix(vec3(.46,.24,.40),vec3(.040,.045,.105),pow(k,.6)),mix(vec3(.10,.10,.24),vec3(.012,.016,.045),k),uD);bc*=1.+.25*smoothstep(.2,-.5,u);bc=mix(bc,sk(vec2(q.x,.03)),(1.-k)*.32*smoothstep(.25,0.,q.y));c=mix(c,bc,max(in1,an));
  float wn=mix(6.,9.,k);vec2 g=vec2((u/w*.5+.5)*wn,q.y*mix(120.,74.,k));vec2 wi=floor(g);vec2 wf=fract(g)-.5;float rr=h1(wi+id*7.3+f*41.);float on=step(mix(.62,.40,uD)-.0,rr)*step(.2,h1(vec2(wi.y,id+f)));float tw=.75+.25*sin(t*.4+rr*60.);on*=step(.03,fract(rr*13.+t*.0035));
  vec3 wc=mix(vec3(1.,.74,.38),fract(rr*31.)<.22?vec3(.52,.78,1.):vec3(1.,.86,.62),fract(rr*7.));float pane=smoothstep(.40,.30,abs(wf.x))*smoothstep(.36,.26,abs(wf.y));c+=wc*pane*on*tw*in1*step(q.y,tier-.012)*mix(.34,.78,k)*(1.+uE*.8);
  if(r>.62)c+=vec3(1.,.12,.10)*exp(-length(vec2(u/n,q.y-h-.055))*190.)*(.5+.5*sin(t*1.6+id))*1.3;
  if(L==3&&r2<.17){float nn=smoothstep(.10,.07,abs(u-.30))*step(.035,q.y)*step(q.y,h*.72);vec3 nc=r<.33?vec3(1.,.16,.50):r<.66?vec3(.10,.80,1.):vec3(1.,.55,.12);c+=nc*nn*(.55+.45*step(.35,fract(q.y*34.)))*.85*(1.+uB);c+=nc*exp(-abs(u-.30)*5.)*step(q.y,h)*.10;}}
 return c;}
vec3 scene(vec2 uv,vec2 p){float t=uT*uF,hz=-.17;vec2 q=p-vec2(0,hz);vec3 c;if(q.y>0.)c=town(q);else{float w=min(1.,-q.y*7.);vec2 r=vec2(q.x,-q.y*1.25);float a=n2(vec2(q.x*8.+t*.2,q.y*70./(1.-q.y*3.)+t*.8)),b=n2(vec2(q.x*26.-t*.4,q.y*150./(1.-q.y*4.)-t*1.1));r.x+=(a-.5)*.030*w+(b-.5)*.012*w;r.y+=(b-.5)*.09*w+(a-.5)*.05*w;r.y=max(r.y,.001);
  c=vec3(0);for(int i=0;i<4;i++)c+=town(vec2(r.x,max(.001,r.y+(float(i)-1.5)*.020*w)));c*=.25;c=c*mix(.80,.46,smoothstep(0.,-.33,q.y))+vec3(.004,.008,.025);}
 float by=abs(q.y-.012);c=mix(c,vec3(.03,.03,.07),smoothstep(.0045,.003,by));for(int i=0;i<2;i++){float f=float(i);float x=(q.x*(9.+f*3.)+t*(f<.5?.55:-.42));float cx=fract(x)-.5;float r=h1(floor(x)+f*50.);c+=(f<.5?vec3(1.,.85,.62):vec3(1.,.14,.10))*exp(-length(vec2(cx/(9.+f*3.),q.y-.017-.003*f))*260.)*step(.35,r)*1.4;}
 c+=vec3(1.,.75,.45)*exp(-length(vec2((fract(q.x*7.)-.5)/7.,q.y-.026))*200.)*.9;c*=1.-.26*dot(p,p);return pow(tone(c*1.18),vec3(.90));}`,
  // The cover melted into slow light
  // The cover itself in the middle, melting into its own flowing colours
  flow: COMMON + `
vec3 middle(vec2 p,vec3 c,float t){float a=uR.x/uR.y;vec2 q=p/max(1.,min(a,1.6)*.8);
 q+=.010*vec2(sin(q.y*7.+t*9.),cos(q.x*6.-t*8.))+.02*(vec2(fbm(p*3.+t*2.),fbm(p*3.+9.-t*2.))-.5);q*=.98-.02*sin(t*3.)-uB*.02;
 float edge=max(abs(q.x),abs(q.y))+.10*(fbm(p*4.+t*2.)-.5);return mix(texture(uA,clamp(q+.5,.002,.998)).rgb,c,smoothstep(.30,.50,edge));}
vec3 scene(vec2 uv,vec2 p){float t=uT*uF*.09;vec2 q=p*.62*rot(t*.35);vec2 w=vec2(fbm(q*1.5+t),fbm(q*1.5+vec2(4.,1.)-t));w=vec2(fbm(q*1.3+w*2.2+t*.6),fbm(q*1.3+w*2.4+7.));
 vec2 u=.5+q*.75+(w-.5)*(1.5+uB*.35);u=abs(fract(u*.5+.25)*2.-1.);vec3 c=textureLod(uA,u,4.6).rgb;vec3 d=textureLod(uA,1.-u.yx,5.4).rgb;
 c=mix(c,d,smoothstep(.35,.75,w.y)*.55);float l=dot(c,vec3(.3,.6,.1));c=mix(vec3(l),c,1.38);c*=.80+.55*smoothstep(.3,.72,w.x)+uE*.25;
 c=middle(p,c,t);c*=mix(1.,.62,uD);return clamp(c*(1.-.45*dot(p,p)*.7),0.,1.);}`,
  // The cover as a sky above moving water
  mirror: COMMON + WAVES + `
vec3 cov(vec2 p){float asp=uR.x/uR.y;float a=max(asp,1.);vec2 u=vec2(p.x/a+.5+uM.x*.012,.5+p.y/a);u=.5+(u-.5)*(.94-.03*sin(uT*.13*uF)-uB*.015);
 float l=dot(textureLod(uA,u,3.).rgb,vec3(.333));u+=vec2(sin(uT*.23*uF),cos(uT*.19*uF))*.012*(l-.4)+uM*.018*(l-.4);return texture(uA,clamp(u,.002,.998)).rgb;}
vec3 scene(vec2 uv,vec2 p){float hz=mix(-.12,.10,uD);vec2 q=p-vec2(0,hz);if(q.y>0.)return cov(vec2(p.x,q.y-.22))*(1.-.22*dot(p,p));
 float d=.16/(-q.y+.022);vec2 w=vec2(p.x*d*5.,d*9.+uT*uF*.3);float e=.06;float a=wave(w,10),bx=wave(w+vec2(e,0),10),by=wave(w+vec2(0,e),10);
 vec2 n=vec2(a-bx,a-by)/e;float k=min(1.,-q.y*5.);vec2 r=vec2(p.x+n.x*.17*k,-q.y*1.15+n.y*.34*k);r.y=max(r.y,.002);
 vec3 c=cov(vec2(r.x,r.y-.22));c=c*mix(.86,.42,smoothstep(0.,-.42,q.y));c+=textureLod(uA,vec2(.5,.62),6.).rgb*pow(max(n.y,0.),2.)*.55*k;
 return c*(1.-.3*dot(p,p));}`,
  // A dim backdrop for the cover made of particles
  dust: COMMON + `
vec3 scene(vec2 uv,vec2 p){vec3 c=textureLod(uA,vec2(.5)+p*.35*rot(uT*.02),6.).rgb;return c*.16*(1.-.8*dot(p,p)*.7)+.010;}`,
};

export type SceneShader = keyof typeof SCENES;

export const FULLSCREEN_VERTEX = `#version 300 es
void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,0.,1.);}`;

export function sceneFragment(id: SceneShader) {
  return SCENES[id] + MAIN;
}

// uMode 0 draws star dust, uMode 1 draws the album cover as particles.
export const POINTS_VERTEX = `#version 300 es
precision highp float;uniform vec2 uR,uM;uniform float uT,uB,uE,uD,uF,uMode;uniform sampler2D uA;out vec4 v;
float h(float x){uint n=floatBitsToUint(x)*747796405u+2891336453u;n=((n>>((n>>28u)+4u))^n)*277803737u;return float((n>>22u)^n)/4294967295.;}
void main(){float i=float(gl_VertexID);vec4 r=vec4(h(i+.1),h(i*1.7+3.3),h(i*2.3+7.7),h(i*.7+1.9));float t=uT*uF,asp=uR.x/uR.y;
 if(uMode<.5){float k=floor(r.x*7.);vec3 c[7]=vec3[7](vec3(-.44,.46,0.),vec3(.50,.40,.2),vec3(-.62,-.36,.1),vec3(.60,-.40,-.2),vec3(-.98,.12,.3),vec3(.98,.05,.1),vec3(-.12,-.56,.3));
  vec3 a[7]=vec3[7](vec3(1.,.36,.72),vec3(.42,.36,1.),vec3(.38,.34,1.),vec3(1.,.48,.36),vec3(.50,.36,.95),vec3(1.,.40,.66),vec3(.95,.45,.85));
  int K=int(k);float an=r.y*6.283,z=r.z*2.-1.;float br=.70+.30*sin(an*3.+z*5.+k)*sin(an*2.-z*4.+k*2.);float ra=pow(r.w,.55)*.34*br*(1.+uB*.22);
  vec3 q=c[K]*vec3(asp*.62,1.,1.)+ra*vec3(cos(an)*sqrt(1.-z*z)*1.25,sin(an)*sqrt(1.-z*z),z);
  q.xy+=.028*vec2(sin(q.y*9.+t*.6+k),cos(q.x*8.-t*.5+k*2.));if(r.w>.93)q.xy+=(vec2(h(i*3.),h(i*5.))-.5)*.8;
  float dp=1./(1.6-q.z*.5);q.xy+=uM*.05*(q.z+.4);q.xy*=1.+uD*.35;gl_Position=vec4(q.x*2./asp,q.y*2.,0.,1.);
  gl_PointSize=uR.y/720.*(1.5+3.4*h(i*4.4)*dp);vec3 cc=mix(a[K],a[(K+3)%7],step(.80,h(i*9.1)));v=vec4(cc*(.55+.75*h(i*6.)),.80);
 }else{float n=190.;vec2 g=vec2(mod(i,n),floor(i/n))/n;vec3 c=textureLod(uA,g,1.).rgb;float l=dot(c,vec3(.3,.6,.1));vec3 q=vec3(g-.5,(l-.35)*.38*(1.+uB*1.6));
  float w=sin(length(g-.5)*18.-t*2.2)*.020*(1.+uE*4.);q.z+=w;float ds=smoothstep(.36,.74,length(g-.5)+.16*(r.x-.5));
  q+=ds*(r.yzw-.5)*vec3(1.1,.75,1.)*(.55+.25*sin(t*.35+r.x*6.));q.xy+=ds*.05*vec2(sin(t*.4+r.y*6.),cos(t*.33+r.z*6.));
  float a=-.34+.22*sin(t*.13)+uM.x*.35,b=.10+uM.y*.2;q.xz=mat2(cos(a),-sin(a),sin(a),cos(a))*q.xz;q.yz=mat2(cos(b),-sin(b),sin(b),cos(b))*q.yz;
  q*=1.22;float p=1.7/(1.7-q.z);q.xy*=p;q.x+=asp>1.2?.20*asp*.5:0.;q.y+=.05;gl_Position=vec4(q.x*2./asp,q.y*2.,0.,1.);
  gl_PointSize=uR.y/720.*(2.0+2.6*l)*p*(1.+ds*.4);v=vec4(c*1.25+.03,mix(.95,.55,ds));}}`;

export const POINTS_FRAGMENT = `#version 300 es
precision highp float;in vec4 v;out vec4 o;void main(){float d=length(gl_PointCoord-.5);float a=smoothstep(.5,.28,d)*v.a;o=vec4(v.rgb*a,a);}`;
