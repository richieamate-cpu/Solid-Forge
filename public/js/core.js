/* ---------- geometry core: primitives, CSG, STEP/STL/ZIP writers, STEP reader ---------- */
var CORE=(function(){
const TYPES={
 box:{label:'Box',p:{w:40,d:30,h:20,fillet:0,chamfer:0}},
 cylinder:{label:'Cylinder',p:{r:10,h:30,fillet:0,chamfer:0}},
 tube:{label:'Tube',p:{ro:12,ri:8,h:30}},
 cone:{label:'Cone',p:{r1:12,r2:4,h:25}},
 sphere:{label:'Sphere',p:{r:12}},
 torus:{label:'Torus',p:{R:16,r:4}},
 wedge:{label:'Wedge',p:{w:30,d:10,h:30}},
 hexprism:{label:'Hex prism',p:{s:17,h:8}},
 slot:{label:'Slot',p:{l:30,r:4,h:10}},
 mesh:{label:'Imported',p:{scale:1}}
};
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const nrm=a=>{const l=Math.hypot(a[0],a[1],a[2])||1;return [a[0]/l,a[1]/l,a[2]/l]};
function newellRaw(v){let x=0,y=0,z=0;for(let i=0;i<v.length;i++){const a=v[i],b=v[(i+1)%v.length];x+=(a[1]-b[1])*(a[2]+b[2]);y+=(a[2]-b[2])*(a[0]+b[0]);z+=(a[0]-b[0])*(a[1]+b[1])}return [x,y,z]}
function newell(v){const r=newellRaw(v),l=Math.hypot(r[0],r[1],r[2]);return l<1e-12?null:[r[0]/l,r[1]/l,r[2]/l]}
function perp(n){const a=Math.abs(n[0])<0.9?[1,0,0]:[0,1,0];return nrm(cross(n,a))}

function baseGeom(p,store){
 const T=THREE,q=p.params,Z=g=>g.rotateX(Math.PI/2),pos=x=>Math.max(x,0.01);
 const seg=r=>Math.max(48,Math.min(160,Math.ceil(Math.PI/Math.acos(1-Math.min(0.004/Math.max(r,0.01),0.5)))));
 const ext=(sh,h,n)=>{const g=new T.ExtrudeGeometry(sh,{depth:h,bevelEnabled:false,curveSegments:Math.ceil((n||64)/2)});g.translate(0,0,-h/2);return g};
 const edge=(lim)=>{const f=Math.max(0,+q.fillet||0),c=Math.max(0,+q.chamfer||0);const r=Math.min(f>0?f:c,lim-0.01);return r>0.01?{r,round:f>0}:null};
 let g;
 switch(p.type){
  case 'box':{const w=pos(q.w),d=pos(q.d),h=pos(q.h),E=edge(Math.min(w,d,h)/2);
   if(!E){g=new T.BoxGeometry(w,d,h);break}
   if(E.round&&T.RoundedBoxGeometry){g=new T.RoundedBoxGeometry(w,d,h,Math.max(4,Math.min(10,Math.ceil(E.r*2)+2)),E.r);break}
   const r=E.r,iw=w/2-r,id=d/2-r,sh=new T.Shape(),k=0.0005;sh.moveTo(-iw+k,-id);sh.lineTo(iw-k,-id);sh.absarc(iw-k,-id+k,k,-Math.PI/2,0,false);sh.lineTo(iw,id-k);sh.absarc(iw-k,id-k,k,0,Math.PI/2,false);
   sh.lineTo(-iw+k,id);sh.absarc(-iw+k,id-k,k,Math.PI/2,Math.PI,false);sh.lineTo(-iw,-id+k);sh.absarc(-iw+k,-id+k,k,Math.PI,Math.PI*1.5,false);
   g=new T.ExtrudeGeometry(sh,{depth:Math.max(h-2*r,0.001),bevelEnabled:true,bevelThickness:r,bevelSize:r,bevelOffset:0,bevelSegments:E.round?Math.max(4,Math.min(12,Math.ceil(r*2))):1,curveSegments:E.round?Math.max(4,Math.min(12,Math.ceil(r*2))):1});
   g.translate(0,0,-(h-2*r)/2);break}
  case 'cylinder':{const R=pos(q.r),h=pos(q.h),n=seg(R),E=edge(Math.min(R,h/2));
   if(!E){g=Z(new T.CylinderGeometry(R,R,h,n));break}
   const r=E.r,pts=[new T.Vector2(0,-h/2),new T.Vector2(R-r,-h/2)],m=E.round?Math.max(4,Math.min(12,Math.ceil(r*2))):1;
   for(let i=1;i<=m;i++){const a=-Math.PI/2+i/m*Math.PI/2;pts.push(E.round?new T.Vector2(R-r+r*Math.cos(a),-h/2+r+r*Math.sin(a)):new T.Vector2(R,-h/2+r))}
   for(let i=0;i<=m;i++){const a=i/m*Math.PI/2;pts.push(E.round?new T.Vector2(R-r+r*Math.cos(a),h/2-r+r*Math.sin(a)):(i?new T.Vector2(R-r,h/2):new T.Vector2(R,h/2-r)))}
   pts.push(new T.Vector2(0,h/2));const uniq=pts.filter((v,i)=>!i||v.distanceTo(pts[i-1])>1e-6);
   g=Z(new T.LatheGeometry(uniq,n));g.rotateZ(0);break}
  case 'cone':g=Z(new T.CylinderGeometry(Math.max(q.r2,0),pos(q.r1),pos(q.h),seg(Math.max(q.r1,q.r2))));break;
  case 'tube':{const ro=pos(q.ro),ri=Math.min(Math.max(q.ri,0),ro-0.01);const sh=new T.Shape();sh.absarc(0,0,ro,0,Math.PI*2,false);
   if(ri>0.01){const hp=new T.Path();hp.absarc(0,0,ri,0,Math.PI*2,true);sh.holes.push(hp)}g=ext(sh,pos(q.h),seg(ro));break}
  case 'sphere':{const n=Math.min(96,seg(q.r));g=new T.SphereGeometry(pos(q.r),n,Math.ceil(n/2));break}
  case 'torus':g=new T.TorusGeometry(pos(q.R),Math.min(pos(q.r),pos(q.R)),Math.min(64,seg(q.r)),Math.min(160,seg(q.R+q.r)));break;
  case 'wedge':{const w=pos(q.w),h=pos(q.h),d=pos(q.d);const sh=new T.Shape();sh.moveTo(-w/2,-h/2);sh.lineTo(w/2,-h/2);sh.lineTo(-w/2,h/2);sh.closePath();
   g=new T.ExtrudeGeometry(sh,{depth:d,bevelEnabled:false});g.rotateX(Math.PI/2);g.translate(0,d/2,0);break}
  case 'hexprism':{const R=pos(q.s)/Math.sqrt(3);g=Z(new T.CylinderGeometry(R,R,pos(q.h),6));break}
  case 'slot':{const r=pos(q.r),c=Math.max(pos(q.l)/2-r,0),n=seg(r);const sh=new T.Shape();sh.absarc(c,0,r,-Math.PI/2,Math.PI/2,false);sh.absarc(-c,0,r,Math.PI/2,Math.PI*1.5,false);sh.closePath();g=ext(sh,pos(q.h),n);break}
  case 'mesh':{const src=store&&store[p.id];g=src?src.clone():new T.BoxGeometry(1,1,1);const s=pos(q.scale);g.scale(s,s,s);break}
  default:g=new T.BoxGeometry(10,10,10);
 }
 return g.index?g.toNonIndexed():g;
}
function partMatrix(p){const d=Math.PI/180;return new THREE.Matrix4().compose(new THREE.Vector3(...p.pos),new THREE.Quaternion().setFromEuler(new THREE.Euler(p.rot[0]*d,p.rot[1]*d,p.rot[2]*d,'XYZ')),new THREE.Vector3(1,1,1))}
function geomPolys(g,m){
 const a=g.attributes.position.array,out=[],v=new THREE.Vector3();
 for(let i=0;i+8<a.length;i+=9){const t=[];for(let k=0;k<3;k++){v.set(a[i+3*k],a[i+3*k+1],a[i+3*k+2]);if(m)v.applyMatrix4(m);t.push([v.x,v.y,v.z])}
  const n=newellRaw(t);if(Math.hypot(n[0],n[1],n[2])>1e-9)out.push(t)}
 return out;
}
function bboxOf(ps){const mn=[1e18,1e18,1e18],mx=[-1e18,-1e18,-1e18];for(const p of ps)for(const v of p)for(let k=0;k<3;k++){if(v[k]<mn[k])mn[k]=v[k];if(v[k]>mx[k])mx[k]=v[k]}return {mn,mx}}
const overlap=(a,b)=>[0,1,2].every(k=>a.mn[k]<=b.mx[k]+1e-6&&b.mn[k]<=a.mx[k]+1e-6);

/* BSP CSG (after Evan Wallace's csg.js) */
const EPS=1e-5;
function mk(v){const n=newell(v)||[0,0,1];return {v,n,w:dot(n,v[0])}}
function split(pl,poly,cf,cb,f,b){
 let pt=0;const ts=[];
 for(const v of poly.v){const t=dot(pl.n,v)-pl.w;const ty=t<-EPS?2:t>EPS?1:0;pt|=ty;ts.push(ty)}
 if(pt===0)(dot(pl.n,poly.n)>0?cf:cb).push(poly);
 else if(pt===1)f.push(poly);else if(pt===2)b.push(poly);
 else{const fv=[],bv=[],n=poly.v.length;
  for(let i=0;i<n;i++){const j=(i+1)%n,ti=ts[i],tj=ts[j],vi=poly.v[i],vj=poly.v[j];
   if(ti!==2)fv.push(vi);if(ti!==1)bv.push(vi);
   if((ti|tj)===3){const d=sub(vj,vi),t=(pl.w-dot(pl.n,vi))/dot(pl.n,d),x=[vi[0]+d[0]*t,vi[1]+d[1]*t,vi[2]+d[2]*t];fv.push(x);bv.push(x)}}
  if(fv.length>=3)f.push({v:fv,n:poly.n,w:poly.w});if(bv.length>=3)b.push({v:bv,n:poly.n,w:poly.w})}
}
class Node{
 constructor(ps){this.pl=null;this.f=null;this.b=null;this.ps=[];if(ps)this.build(ps)}
 invert(){for(const p of this.ps){p.v=p.v.slice().reverse();p.n=[-p.n[0],-p.n[1],-p.n[2]];p.w=-p.w}
  if(this.pl)this.pl={n:[-this.pl.n[0],-this.pl.n[1],-this.pl.n[2]],w:-this.pl.w};
  if(this.f)this.f.invert();if(this.b)this.b.invert();const t=this.f;this.f=this.b;this.b=t}
 clip(ps){if(!this.pl)return ps.slice();let f=[],b=[];for(const p of ps)split(this.pl,p,f,b,f,b);
  if(this.f)f=this.f.clip(f);b=this.b?this.b.clip(b):[];return f.concat(b)}
 clipTo(n){this.ps=n.clip(this.ps);if(this.f)this.f.clipTo(n);if(this.b)this.b.clipTo(n)}
 all(){let r=this.ps.slice();if(this.f)r=r.concat(this.f.all());if(this.b)r=r.concat(this.b.all());return r}
 build(ps){if(!ps.length)return;if(!this.pl)this.pl={n:ps[0].n,w:ps[0].w};const f=[],b=[];
  for(const p of ps)split(this.pl,p,this.ps,this.ps,f,b);
  if(f.length){if(!this.f)this.f=new Node();this.f.build(f)}if(b.length){if(!this.b)this.b=new Node();this.b.build(b)}}
}
function csgSub(a,b){const A=new Node(a.map(mk)),B=new Node(b.map(mk));A.invert();A.clipTo(B);B.clipTo(A);B.invert();B.clipTo(A);B.invert();A.build(B.all());A.invert();return A.all().map(p=>p.v)}

/* topology for STEP: weld, fix T-junctions, merge coplanar faces into loops */
function topo(polys){
 const map=new Map(),verts=[],q=1e-4;
 const vi=p=>{const k=Math.round(p[0]/q)+','+Math.round(p[1]/q)+','+Math.round(p[2]/q);let i=map.get(k);if(i===undefined){i=verts.length;verts.push(p);map.set(k,i)}return i};
 let ps=[];
 for(const v of polys){const ids=[];for(const p of v){const i=vi(p);if(ids[ids.length-1]!==i)ids.push(i)}if(ids.length>1&&ids[0]===ids[ids.length-1])ids.pop();if(ids.length>=3)ps.push(ids)}
 if(ps.length<40000){
  const order=verts.map((_,i)=>i).sort((a,b)=>verts[a][0]-verts[b][0]),xs=order.map(i=>verts[i][0]),tol=1e-3;
  const lb=x=>{let lo=0,hi=xs.length;while(lo<hi){const m=(lo+hi)>>1;if(xs[m]<x)lo=m+1;else hi=m}return lo};
  ps=ps.map(ids=>{const out=[];for(let k=0;k<ids.length;k++){const a=ids[k],b=ids[(k+1)%ids.length];out.push(a);
   const A=verts[a],B=verts[b],d=sub(B,A),L2=dot(d,d);if(L2<1e-12)continue;
   const x1=Math.max(A[0],B[0])+tol,ins=[];
   for(let m=lb(Math.min(A[0],B[0])-tol);m<xs.length&&xs[m]<=x1;m++){const i=order[m];if(i===a||i===b)continue;const V=verts[i],t=dot(sub(V,A),d)/L2;if(t<=1e-6||t>=1-1e-6)continue;
    const px=A[0]+d[0]*t-V[0],py=A[1]+d[1]*t-V[1],pz=A[2]+d[2]*t-V[2];if(px*px+py*py+pz*pz<tol*tol)ins.push([t,i])}
   ins.sort((u,v)=>u[0]-v[0]);for(const x of ins)out.push(x[1])}return out});
 }
 const groups=new Map();
 for(const ids of ps){const n=newell(ids.map(i=>verts[i]));if(!n)continue;const w=dot(n,verts[ids[0]]);
  const key=n.map(x=>Math.round(x*2e3)).join()+'|'+Math.round(w*200);let g=groups.get(key);if(!g){g={n,polys:[]};groups.set(key,g)}g.polys.push(ids)}
 const faces=[];
 for(const g of groups.values()){
  const de=new Map();
  for(const ids of g.polys)for(let k=0;k<ids.length;k++){const a=ids[k],b=ids[(k+1)%ids.length],rk=b+'_'+a,c=de.get(rk);
   if(c){if(c===1)de.delete(rk);else de.set(rk,c-1)}else de.set(a+'_'+b,(de.get(a+'_'+b)||0)+1)}
  const nx=new Map();
  for(const [k,c] of de){const [a,b]=k.split('_').map(Number);if(!nx.has(a))nx.set(a,[]);for(let i=0;i<c;i++)nx.get(a).push(b)}
  const loops=[];
  for(const [s,list] of nx){while(list.length){const lp=[s];let cur=list.pop(),guard=0,ok=true;
   while(cur!==s){if(guard++>1e6){ok=false;break}lp.push(cur);const l=nx.get(cur);if(!l||!l.length){ok=false;break}cur=l.pop()}
   if(ok&&lp.length>=3)loops.push(lp)}}
  if(!loops.length)continue;
  const u=perp(g.n),v=cross(g.n,u),p2=i=>[dot(verts[i],u),dot(verts[i],v)];
  const info=loops.map(lp=>({lp,a:dot(newellRaw(lp.map(i=>verts[i])),g.n)/2}));
  let outs=info.filter(x=>x.a>0),holes=info.filter(x=>x.a<=0);
  if(!outs.length){outs=[holes.sort((x,y)=>Math.abs(y.a)-Math.abs(x.a)).shift()]}
  const fs=outs.map(o=>({n:g.n,loops:[o.lp],a:o.a,poly:o.lp.map(p2)}));
  const inside=(pt,pg)=>{let c=false;for(let i=0,j=pg.length-1;i<pg.length;j=i++){const a=pg[i],b=pg[j];if((a[1]>pt[1])!==(b[1]>pt[1])&&pt[0]<(b[0]-a[0])*(pt[1]-a[1])/(b[1]-a[1])+a[0])c=!c}return c};
  for(const h of holes){if(h.lp.length<3)continue;const hp=h.lp.map(p2),pt=[hp.reduce((s,x)=>s+x[0],0)/hp.length,hp.reduce((s,x)=>s+x[1],0)/hp.length];
   const cand=fs.filter(f=>inside(hp[0],f.poly)||inside(pt,f.poly)).sort((x,y)=>x.a-y.a);(cand[0]||fs[0]).loops.push(h.lp)}
  for(const f of fs)faces.push({n:f.n,loops:f.loops});
 }
 return {verts,faces};
}

function stepText(name,solids){
 const L=[];let id=0;const E=s=>{L.push('#'+(++id)+'='+s+';');return '#'+id};
 const R=x=>{if(!isFinite(x)||Math.abs(x)<1e-9)x=0;let s=x.toFixed(6).replace(/0+$/,'');if(s==='-0.')s='0.';return s};
 const P=p=>'('+R(p[0])+','+R(p[1])+','+R(p[2])+')';
 const S=s=>"'"+String(s).replace(/[^\x20-\x7e]/g,'').replace(/\\/g,'\\\\').replace(/'/g,"''")+"'";
 const len=E("(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))"),ang=E("(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))"),sol=E("(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())");
 const unc=E("UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-04),"+len+",'distance_accuracy_value','confusion accuracy')");
 const ctx=E("(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT(("+unc+"))GLOBAL_UNIT_ASSIGNED_CONTEXT(("+len+","+ang+","+sol+"))REPRESENTATION_CONTEXT('Context #1','3D Context with UNIT and UNCERTAINTY'))");
 const ax0=E("AXIS2_PLACEMENT_3D('',"+E("CARTESIAN_POINT('',(0.,0.,0.))")+","+E("DIRECTION('',(0.,0.,1.))")+","+E("DIRECTION('',(1.,0.,0.))")+")");
 const items=[ax0],styled=[];let nf=0;
 for(const so of solids){
  const {verts,faces}=topo(so.polys);if(!faces.length)continue;
  const vp=[],VP=i=>vp[i]||(vp[i]=E("VERTEX_POINT(''"+","+E("CARTESIAN_POINT('',"+P(verts[i])+")")+")"));
  const edges=new Map(),fids=[];
  for(const f of faces){
   const bounds=f.loops.map((lp,li)=>{const oes=[];
    for(let k=0;k<lp.length;k++){const a=lp[k],b=lp[(k+1)%lp.length];if(a===b)continue;const key=a<b?a+'_'+b:b+'_'+a;let e=edges.get(key);
     if(!e){const d=sub(verts[b],verts[a]),l=Math.hypot(d[0],d[1],d[2]);const ln=E("LINE('',"+E("CARTESIAN_POINT('',"+P(verts[a])+")")+","+E("VECTOR('',"+E("DIRECTION('',"+P(d.map(x=>x/l))+")")+","+R(l)+")")+")");
      e={id:E("EDGE_CURVE('',"+VP(a)+","+VP(b)+","+ln+",.T.)"),a};edges.set(key,e)}
     oes.push(E("ORIENTED_EDGE('',*,*,"+e.id+","+(e.a===a?'.T.':'.F.')+")"))}
    return E((li?'FACE_BOUND':'FACE_OUTER_BOUND')+"(''"+","+E("EDGE_LOOP('',("+oes.join(',')+"))")+",.T.)")});
   const o=verts[f.loops[0][0]];
   const pl=E("PLANE('',"+E("AXIS2_PLACEMENT_3D('',"+E("CARTESIAN_POINT('',"+P(o)+")")+","+E("DIRECTION('',"+P(f.n)+")")+","+E("DIRECTION('',"+P(perp(f.n))+")")+")")+")");
   fids.push(E("ADVANCED_FACE('',("+bounds.join(',')+"),"+pl+",.T.)"));nf++;
  }
  const br=E("MANIFOLD_SOLID_BREP("+S(so.name||'solid')+","+E("CLOSED_SHELL('',("+fids.join(',')+"))")+")");items.push(br);
  const c=/^#[0-9a-f]{6}$/i.test(so.color||'')?so.color:'#a9b4b0',rgb=[1,3,5].map(i=>parseInt(c.substr(i,2),16)/255);
  const col=E("COLOUR_RGB(''"+","+R(rgb[0])+","+R(rgb[1])+","+R(rgb[2])+")");
  const sty=E("PRESENTATION_STYLE_ASSIGNMENT(("+E("SURFACE_STYLE_USAGE(.BOTH.,"+E("SURFACE_SIDE_STYLE('',("+E("SURFACE_STYLE_FILL_AREA("+E("FILL_AREA_STYLE('',("+E("FILL_AREA_STYLE_COLOUR('',"+col+")")+"))")+")")+"))")+")")+"))");
  styled.push(E("STYLED_ITEM('color',("+sty+"),"+br+")"));
 }
 const actx=E("APPLICATION_CONTEXT('core data for automotive mechanical design processes')");
 E("APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,"+actx+")");
 const pctx=E("PRODUCT_CONTEXT('',"+actx+",'mechanical')");
 const prod=E("PRODUCT("+S(name)+","+S(name)+",'',("+pctx+"))");
 E("PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,("+prod+"))");
 const pdf=E("PRODUCT_DEFINITION_FORMATION('','',"+prod+")");
 const pd=E("PRODUCT_DEFINITION('design','',"+pdf+","+E("PRODUCT_DEFINITION_CONTEXT('part definition',"+actx+",'design')")+")");
 const pds=E("PRODUCT_DEFINITION_SHAPE('','',"+pd+")");
 const rep=E("ADVANCED_BREP_SHAPE_REPRESENTATION("+S(name)+",("+items.join(',')+"),"+ctx+")");
 E("SHAPE_DEFINITION_REPRESENTATION("+pds+","+rep+")");
 if(styled.length)E("MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION('',("+styled.join(',')+"),"+ctx+")");
 const ts=new Date().toISOString().slice(0,19);
 return {text:"ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('Solid Forge parametric model'),'2;1');\nFILE_NAME("+S(name+'.step')+",'"+ts+"',(''),(''),'Solid Forge','Solid Forge','');\nFILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));\nENDSEC;\nDATA;\n"+L.join('\n')+"\nENDSEC;\nEND-ISO-10303-21;\n",faces:nf,solids:items.length-1};
}

function stlBinary(solids){
 let n=0;for(const s of solids)for(const p of s.polys)n+=p.length-2;
 const buf=new ArrayBuffer(84+50*n),dv=new DataView(buf);dv.setUint32(80,n,true);let o=84;
 for(const s of solids)for(const p of s.polys){const nn=newell(p)||[0,0,1];for(let i=1;i<p.length-1;i++){
  for(const x of nn){dv.setFloat32(o,x,true);o+=4}for(const v of [p[0],p[i],p[i+1]])for(const x of v){dv.setFloat32(o,x,true);o+=4}o+=2}}
 return new Uint8Array(buf);
}

const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
function crc32(u){let c=0xFFFFFFFF;for(let i=0;i<u.length;i++)c=CRC[(c^u[i])&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0}
function zip(files){
 const enc=new TextEncoder(),parts=[],cd=[];let off=0;const d=new Date();
 const tm=(d.getHours()<<11)|(d.getMinutes()<<5)|(d.getSeconds()>>1),dt=((d.getFullYear()-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate();
 for(const f of files){const nm=enc.encode(f.name),data=f.data,crc=crc32(data);
  const h=new DataView(new ArrayBuffer(30));h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x0800,true);h.setUint16(8,0,true);h.setUint16(10,tm,true);h.setUint16(12,dt,true);h.setUint32(14,crc,true);h.setUint32(18,data.length,true);h.setUint32(22,data.length,true);h.setUint16(26,nm.length,true);h.setUint16(28,0,true);
  parts.push(new Uint8Array(h.buffer),nm,data);
  const c=new DataView(new ArrayBuffer(46));c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x0800,true);c.setUint16(10,0,true);c.setUint16(12,tm,true);c.setUint16(14,dt,true);c.setUint32(16,crc,true);c.setUint32(20,data.length,true);c.setUint32(24,data.length,true);c.setUint16(28,nm.length,true);c.setUint32(42,off,true);
  cd.push(new Uint8Array(c.buffer),nm);off+=30+nm.length+data.length}
 let cs=0;for(const x of cd)cs+=x.length;
 const e=new DataView(new ArrayBuffer(22));e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,cs,true);e.setUint32(16,off,true);
 const all=parts.concat(cd,[new Uint8Array(e.buffer)]);let tot=0;for(const x of all)tot+=x.length;const out=new Uint8Array(tot);let k=0;for(const x of all){out.set(x,k);k+=x.length}return out;
}

/* STEP reader: planar faces (line and circle edges) and faceted poly loops */
function readStep(txt){
 const ents=new Map(),ds=txt.indexOf('DATA;');let i=ds<0?0:ds+5,cur='',inS=false;
 for(;i<txt.length;i++){const c=txt[i];if(inS){cur+=c;if(c==="'")inS=false;continue}if(c==="'"){inS=true;cur+=c;continue}
  if(c===';'){const m=/^\s*#(\d+)\s*=\s*([A-Z0-9_]+)\s*\(([\s\S]*)\)\s*$/i.exec(cur);if(m)ents.set(+m[1],{t:m[2].toUpperCase(),s:m[3]});cur='';if(/^\s*ENDSEC/i.test(txt.slice(i+1,i+12)))break;continue}
  cur+=c}
 const pa=s=>{let i=0;const ws=()=>{while(/\s/.test(s[i]))i++};
  const val=()=>{ws();const c=s[i];
   if(c==='('){i++;const a=[];ws();if(s[i]===')'){i++;return a}while(i<s.length){a.push(val());ws();if(s[i]===','){i++;continue}if(s[i]===')'){i++;break}break}return a}
   if(c==="'"){let o='';i++;while(i<s.length){if(s[i]==="'"){if(s[i+1]==="'"){o+="'";i+=2;continue}i++;break}o+=s[i++]}return o}
   if(c==='#'){let j=i+1;while(/\d/.test(s[j]))j++;const r={ref:+s.slice(i+1,j)};i=j;return r}
   if(c==='$'||c==='*'){i++;return null}
   if(c==='.'&&/[A-Z_]/i.test(s[i+1])){const j=s.indexOf('.',i+1);const r={en:s.slice(i+1,j).toUpperCase()};i=j+1;return r}
   const m=/^[-+]?(\d+\.?\d*|\.\d+)(E[-+]?\d+)?/i.exec(s.slice(i));if(m){i+=m[0].length;return parseFloat(m[0])}
   const t=/^[A-Z0-9_]+/i.exec(s.slice(i));if(t){i+=t[0].length;ws();if(s[i]==='('){const v=val();return {typed:t[0],v}}return t[0]}
   i++;return null};
  return val()};
 const cache=new Map(),A=id=>{if(cache.has(id))return cache.get(id);const e=ents.get(id);const v=e?{t:e.t,a:pa('('+e.s+')')}:null;cache.set(id,v);return v};
 const G=r=>r&&r.ref!=null?A(r.ref):null;
 const pt=r=>{const e=G(r);return e&&e.t==='CARTESIAN_POINT'?e.a[1]:null};
 const dir=r=>{const e=G(r);return e?nrm(e.a[1]):[0,0,1]};
 const vpt=r=>{const e=G(r);return e&&e.t==='VERTEX_POINT'?pt(e.a[1]):null};
 const T=x=>x&&x.en==='T';
 let scale=1;if(/CONVERSION_BASED_UNIT\s*\(\s*'INCH'/i.test(txt))scale=25.4;else if(/SI_UNIT\s*\(\s*\$\s*,\s*\.METRE\.\s*\)/i.test(txt)&&!/\.MILLI\.\s*,\s*\.METRE\./i.test(txt))scale=1000;
 const tris=[];let planar=0,skipped=0;
 const loopPts=r=>{const e=G(r);if(!e)return null;
  if(e.t==='POLY_LOOP')return e.a[1].map(pt);
  if(e.t==='VERTEX_LOOP')return null;
  if(e.t!=='EDGE_LOOP')return null;const out=[];
  for(const oer of e.a[1]){const oe=G(oer);if(!oe)return null;const ec=G(oe.a[3]);if(!ec||ec.t!=='EDGE_CURVE')return null;
   const s=vpt(ec.a[1]),f=vpt(ec.a[2]);if(!s||!f)return null;const same=T(ec.a[4]),fw=T(oe.a[4]);const cv=G(ec.a[3]);let seg=[s,f];
   if(cv&&cv.t==='CIRCLE'){const ax=G(cv.a[1]),c=pt(ax.a[1]),z=dir(ax.a[2]);let x=ax.a[3]?dir(ax.a[3]):perp(z);x=nrm(sub(x,z.map(k=>k*dot(x,z))));const y=cross(z,x),rad=cv.a[2];
    const an=p=>{const d=sub(p,c);return Math.atan2(dot(d,y),dot(d,x))};let a0=an(s),a1=an(f);let sw=same?a1-a0:a0-a1;while(sw<=1e-9)sw+=Math.PI*2;
    const n=Math.max(2,Math.ceil(sw/(Math.PI*2)*64));seg=[];for(let k=0;k<=n;k++){const a=a0+(same?1:-1)*sw*k/n;seg.push([c[0]+rad*(Math.cos(a)*x[0]+Math.sin(a)*y[0]),c[1]+rad*(Math.cos(a)*x[1]+Math.sin(a)*y[1]),c[2]+rad*(Math.cos(a)*x[2]+Math.sin(a)*y[2])])}}
   if(!fw)seg=seg.slice().reverse();out.push(...seg.slice(0,-1))}
  return out};
 for(const [id,e] of ents){
  if(!/^(ADVANCED_FACE|FACE_SURFACE|FACE|ORIENTED_FACE)$/.test(e.t))continue;const f=A(id);if(f.t==='ORIENTED_FACE')continue;
  let n=null;if(f.t!=='FACE'){const sf=G(f.a[2]);if(!sf||sf.t!=='PLANE'){skipped++;continue}const ax=G(sf.a[1]);n=dir(ax.a[2]);if(!T(f.a[3]))n=n.map(x=>-x)}
  const loops=[];let bad=false;for(const br of f.a[1]){const b=G(br);if(!b)continue;const lp=loopPts(b.a[1]);if(!lp){bad=true;break}if(lp.length>=3)loops.push(lp)}
  if(bad||!loops.length){skipped++;continue}
  loops.sort((p,q)=>Math.abs(dot(newellRaw(q),n||newell(q)||[0,0,1]))-Math.abs(dot(newellRaw(p),n||newell(p)||[0,0,1])));
  if(!n)n=newell(loops[0])||[0,0,1];const u=perp(n),v=cross(n,u),to2=p=>new THREE.Vector2(dot(p,u),dot(p,v));
  const all=[].concat(...loops);let idx;try{idx=THREE.ShapeUtils.triangulateShape(loops[0].map(to2),loops.slice(1).map(l=>l.map(to2)))}catch(_){skipped++;continue}
  for(const t of idx){let tri=[all[t[0]],all[t[1]],all[t[2]]];const tn=newellRaw(tri);if(dot(tn,n)<0)tri=[tri[0],tri[2],tri[1]];tris.push(tri.map(p=>p.map(x=>x*scale)))}
  planar++}
 return {tris,planar,skipped};
}
return {TYPES,baseGeom,partMatrix,geomPolys,bboxOf,overlap,csgSub,topo,stepText,stlBinary,zip,crc32,readStep,newell,perp,cross,dot,sub};
})();
