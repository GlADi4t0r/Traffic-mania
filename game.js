const $ = s => document.querySelector(s);
const game = $("#game"), loading = $("#loading"), hud = $("#hud");
const status = $("#status"), controls = $("#touch-controls");

function fail(e) {
  loading.hidden = true;
  $("#error").hidden = false;
  $("#error").textContent = `City Drive couldn't continue.\n${e.message || e}`;
  console.error("[City Drive]", e);
}

async function engine() {
  if (window.THREE?.WebGLRenderer) return window.THREE;
  for (const host of ["https://cdn.jsdelivr.net/npm/three@0.160.0", "https://unpkg.com/three@0.160.0"]) {
    try { return await import(`${host}/build/three.module.js`); } catch { /* Try the mirror only on import failure. */ }
  }
  throw new Error("Three.js could not load. Check your connection and reload.");
}

engine().then(start).catch(fail);

function start(T) {
  const touch = matchMedia("(any-pointer: coarse)");
  const renderer = new T.WebGLRenderer({antialias:true, powerPreference:"high-performance"});
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, touch.matches ? 1.45 : 1.9));
  renderer.outputColorSpace = T.SRGBColorSpace;
  const canvas = renderer.domElement;
  canvas.className = "world";
  canvas.setAttribute("aria-label","Island Drive. Right-drag or swipe to look around.");
  game.prepend(canvas);

  const scene = new T.Scene(), camera = new T.PerspectiveCamera(62,1,.25,1750);
  scene.background = new T.Color(0xf7c6a4);
  scene.fog = new T.FogExp2(0xf2c3a6,.00265);
  const PI=Math.PI, TAU=2*PI, CELL=44, ROAD=5.85, EXT=286;
  const clamp=T.MathUtils.clamp, V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
  const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
  const damp=(a,b,k,dt)=>a+(b-a)*(1-Math.exp(-k*dt));
  const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
  let seed=79321;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const pick=a=>a[Math.floor(rand()*a.length)];
  const sunDir=V(-.78,.20,-.60).normalize();
  scene.add(new T.HemisphereLight(0xffd0ae,0x6a6253,1.35));
  const sun=new T.DirectionalLight(0xffb173,2.65);
  sun.position.copy(sunDir).multiplyScalar(200);scene.add(sun);

  const sky=new T.Mesh(new T.SphereGeometry(1250,32,18),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,uniforms:{sunDir:{value:sunDir}},
    vertexShader:`varying vec3 dir;
      void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 dir;uniform vec3 sunDir;
      void main(){vec3 n=normalize(dir);
        float up=smoothstep(-.06,.95,n.y);
        vec3 col=mix(vec3(1.,.75,.56),vec3(.34,.44,.73),smoothstep(0.,.62,up));
        col=mix(col,vec3(.10,.17,.44),smoothstep(.5,1.,up));
        col=mix(col,vec3(1.,.83,.67),exp(-max(0.,n.y)*7.5)*.52);
        float s=max(0.,dot(n,sunDir));
        col+=vec3(1.,.55,.26)*pow(s,6.)*.55;
        col+=vec3(1.,.80,.48)*pow(s,60.)*.5;
        col+=vec3(1.,.96,.82)*smoothstep(.99955,.99988,s);
        float arcX=atan(n.x,n.z),arcY=asin(clamp(n.y,-1.,1.));
        float arcCenter=.10+.63*sqrt(max(0.,1.-pow(arcX/.95,2.)));
        float arcDist=abs(arcY-arcCenter);
        float arcMask=(1.-smoothstep(.012,.032,arcDist))*step(abs(arcX),.95);
        float stripe=clamp((arcY-(arcCenter-.026))/.052,0.,1.);
        vec3 rainbow=vec3(.96,.12,.12);
        rainbow=mix(rainbow,vec3(1.,.48,.08),smoothstep(.12,.19,stripe));
        rainbow=mix(rainbow,vec3(1.,.91,.12),smoothstep(.27,.34,stripe));
        rainbow=mix(rainbow,vec3(.18,.78,.28),smoothstep(.42,.49,stripe));
        rainbow=mix(rainbow,vec3(.12,.48,.95),smoothstep(.57,.64,stripe));
        rainbow=mix(rainbow,vec3(.29,.19,.78),smoothstep(.72,.79,stripe));
        rainbow=mix(rainbow,vec3(.68,.22,.78),smoothstep(.87,.94,stripe));
        col=mix(col,rainbow,arcMask*.72);
        col=mix(col,vec3(.99,.82,.87),(1.-smoothstep(.025,.085,arcDist))*.15*step(abs(arcX),.95));
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`
  }));
  sky.renderOrder=-99;scene.add(sky);

  function texture(w,h,draw,repeat=false) {
    const el=document.createElement("canvas");el.width=w;el.height=h;
    draw(el.getContext("2d"),w,h);
    const t=new T.CanvasTexture(el);t.colorSpace=T.SRGBColorSpace;
    if(repeat)t.wrapS=t.wrapT=T.RepeatWrapping;
    t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
    return t;
  }
  const matte=(color,map=null)=>new T.MeshLambertMaterial({color,map});
  const finish=(color,roughness=.38,metalness=.22)=>new T.MeshStandardMaterial({color,roughness,metalness});
  const cube=new T.BoxGeometry(), oval=new T.SphereGeometry(1,20,14);
  const tuft=new T.IcosahedronGeometry(1,1), pole=new T.CylinderGeometry(1,1,1,14);
  const cream=matte(0xf3e5c9), stone=matte(0xbcb8ac), iron=matte(0x475b64);
  const wood=matte(0x895f42), sandPath=matte(0xdfba88), grass=matte(0x77ac64);
  const trim=[0xeb8067,0x389f9c,0xe4b455].map(c=>matte(c));
  const leaves=[0x328462,0x508d49,0x79a959].map(c=>matte(c));
  const yellow=matte(0xeabf61), chalk=matte(0xf4f0da);

  // The same coastline and height functions drive the terrain, navigation and minimap.
  function coast(x,z) {
    const a=Math.atan2(z,x);
    return Math.pow((x/405)**4+(z/407)**4,.25) /
      (1+.022*Math.sin(3*a+.7)+.016*Math.sin(7*a));
  }
  function height(x,z) {
    const d=coast(x,z), inland=1-smooth(.83,.956,d);
    const rise=19*smooth(145,292,x);
    const hill=70*Math.exp(-((x-148)**2/3100+(z+335)**2/1150));
    const peak=36*Math.exp(-((x-72)**2/1600+(z+342)**2/920));
    return (rise+hill+peak)*inland + 1.6*(1-smooth(.89,1.008,d)) - 4*smooth(.983,1.042,d);
  }
  // Bake the distant grass once. Mipmaps soften the blades into color at distance.
  let grassSeed=517;
  const grassRand=()=>((grassSeed=Math.imul(grassSeed,1664525)+1013904223>>>0)/4294967296);
  const turf=texture(256,256,c=>{
    c.fillStyle="#e2e5d6";c.fillRect(0,0,256,256);
    for(let i=0;i<8500;i++){
      const x=grassRand()*256,y=grassRand()*256;
      const dx=grassRand()*3-1.5,dy=2+grassRand()*4;
      c.strokeStyle=i%3?"#84956f55":"#ffffdf99";
      c.beginPath();
      for(const ox of (x<2?[0,256]:x>254?[0,-256]:[0]))
        for(const oy of (y<6?[0,256]:[0])){
          c.moveTo(x+ox,y+oy);c.lineTo(x+ox+dx,y+oy-dy);
        }
      c.stroke();
    }
  },true);
  const lawnMap=turf.clone();lawnMap.repeat.set(7,7);lawnMap.needsUpdate=true;
  grass.map=lawnMap;
  turf.repeat.set(208,208);
  const groundMat=new T.MeshLambertMaterial({vertexColors:true,map:turf});
  groundMat.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace("#include <map_fragment>",`
      vec3 turfSample=texture2D(map,vMapUv).rgb;
      float meadow=smoothstep(0.01,0.10,vColor.g-vColor.r);
      diffuseColor.rgb*=mix(vec3(1.0),turfSample,meadow);
    `);
  };
  const grassCol=new T.Color(0x88b366), sandCol=new T.Color(0xf3d59b);
  const rockCol=new T.Color(0x939388), col=new T.Color();
  const terrain=new T.PlaneGeometry(936,936,208,208);terrain.rotateX(-PI/2);
  const tp=terrain.attributes.position,colors=[];
  for(let i=0;i<tp.count;i++){
    const x=tp.getX(i),z=tp.getZ(i),h=height(x,z),d=coast(x,z);
    tp.setY(i,h);
    col.copy(grassCol).lerp(rockCol,smooth(23,53,h)).lerp(sandCol,smooth(.858,.904,d));
    col.multiplyScalar(.94+.065*rand());colors.push(col.r,col.g,col.b);
  }
  terrain.setAttribute("color",new T.Float32BufferAttribute(colors,3));terrain.computeVertexNormals();
  scene.add(new T.Mesh(terrain,groundMat));

  const water=new T.Mesh(new T.PlaneGeometry(2400,2400,128,128),new T.ShaderMaterial({
    uniforms:{time:{value:0},lightDir:{value:sunDir}},
    vertexShader:`uniform float time;varying vec3 p;
      void main(){vec4 v=modelMatrix*vec4(position,1.);
        v.y+=.07*sin(v.x*.14+v.z*.07+time*1.45)+.05*sin(v.z*.21-time);
        p=v.xyz;gl_Position=projectionMatrix*viewMatrix*v;}`,
    fragmentShader:`uniform float time;uniform vec3 lightDir;varying vec3 p;
      void main(){float a=atan(p.z,p.x);
        float d=pow(pow(abs(p.x/405.),4.)+pow(abs(p.z/407.),4.),.25)/(1.+.022*sin(3.*a+.7)+.016*sin(7.*a));
        float w=sin(d*420.-time*1.8+sin(p.z*.14+p.x*.09));
        vec3 c=mix(vec3(.11,.60,.60),vec3(.02,.16,.35),smoothstep(.99,1.19,d));
        c+=vec3(.60,.60,.52)*smoothstep(.59,.98,w)*(1.-smoothstep(.99,1.035,d));
        vec3 n=normalize(vec3(.09*cos(p.x*.29+time),1.,.09*sin(p.z*.35-time)));
        c+=vec3(.98,.68,.42)*pow(max(0.,dot(n,normalize(lightDir+normalize(cameraPosition-p)))),96.);
        c=mix(c,vec3(1.,.78,.64),smoothstep(230.,800.,distance(cameraPosition,p)));
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`
  }));
  water.rotation.x=-PI/2;water.position.y=.02;scene.add(water);

  const batches=new Map(),pose=new T.Object3D(),grid=new Map();
  function put(g,m,x,y,z,w,h,d,ry=0,rx=0,rz=0){
    const key=`${g.id}/${m.id}/${Math.floor(x/176)}/${Math.floor(z/176)}`;
    if(!batches.has(key))batches.set(key,{g,m,items:[]});
    pose.position.set(x,y,z);pose.rotation.set(rx,ry,rz,"YXZ");pose.scale.set(w,h,d);
    pose.updateMatrix();batches.get(key).items.push(pose.matrix.clone());
  }
  const box=(m,x,y,z,w,h,d,yaw=0)=>put(cube,m,x,y,z,w,h,d,yaw);
  function solid(x,base,z,w,h,d){
    const b=new T.Box3(V(x-w/2,base-.12,z-d/2),V(x+w/2,base+h,z+d/2));
    for(let i=Math.floor(b.min.x/CELL);i<=Math.floor(b.max.x/CELL);i++)
      for(let j=Math.floor(b.min.z/CELL);j<=Math.floor(b.max.z/CELL);j++){
        const k=`${i},${j}`;if(!grid.has(k))grid.set(k,[]);grid.get(k).push(b);
      }
  }
  function near(x,z,r,fn){
    for(let i=Math.floor((x-r)/CELL);i<=Math.floor((x+r)/CELL);i++)
      for(let j=Math.floor((z-r)/CELL);j<=Math.floor((z+r)/CELL);j++){
        const list=grid.get(`${i},${j}`);if(list)for(const b of list)if(fn(b))return true;
      }
    return false;
  }

  const roadMap=texture(256,256,(c,w,h)=>{
    c.fillStyle="#46525a";c.fillRect(0,0,w,h);
    for(let i=0;i<16000;i++){
      c.fillStyle=i%2?"#ffffff14":"#0c182222";c.fillRect(rand()*w,rand()*h,1.4,1);
    }
  },true);
  const asphalt=matte(0xffffff,roadMap);
  const roads=Array.from({length:14},(_,i)=>(i-6.5)*CELL);
  // One continuous street surface, including junctions: no overlapping asphalt planes.
  const roadVerts=[],roadUV=[],roadIdx=[];
  function roadPatch(x0,x1,z0,z1){
    const n=Math.max(1,Math.ceil((x1-x0)/4));
    const m=Math.max(1,Math.ceil((z1-z0)/7));
    const start=roadVerts.length/3;
    for(let j=0;j<=m;j++)for(let i=0;i<=n;i++){
      const x=x0+(x1-x0)*i/n,z=z0+(z1-z0)*j/m;
      roadVerts.push(x,height(x,z)+.085,z);roadUV.push(x/8,z/8);
    }
    for(let j=0;j<m;j++)for(let i=0;i<n;i++){
      const a=start+j*(n+1)+i,b=a+n+1;
      roadIdx.push(a,b,a+1,a+1,b,b+1);
    }
  }
  for(const r of roads){
    roadPatch(r-ROAD,r+ROAD,-EXT-ROAD,EXT+ROAD);
    for(let i=0;i<roads.length-1;i++)roadPatch(roads[i]+ROAD,roads[i+1]-ROAD,r-ROAD,r+ROAD);
  }
  const rg=new T.BufferGeometry();
  rg.setAttribute("position",new T.Float32BufferAttribute(roadVerts,3));
  rg.setAttribute("uv",new T.Float32BufferAttribute(roadUV,2));rg.setIndex(roadIdx);rg.computeVertexNormals();
  scene.add(new T.Mesh(rg,asphalt));
  // Build all sidewalk rings in one mesh; each corner belongs to just one strip.
  const walkMap=texture(128,128,c=>{
    c.fillStyle="#bcb9af";c.fillRect(0,0,128,128);
    for(let row=0;row<4;row++)for(let j=-1;j<3;j++){
      const x=j*64+(row%2)*32,y=row*32;
      c.fillStyle=["#dad5c9","#d4cec1","#ded9cd"][(row+j+4)%3];
      c.fillRect(x+1,y+1,62,30);
    }
  },true);
  const wp=[],wu=[],wi=[];
  function paving(x0,x1,z0,z1){
    const nx=Math.ceil((x1-x0)/4),nz=Math.ceil((z1-z0)/4),base=wp.length/3;
    for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){
      const x=x0+(x1-x0)*i/nx,z=z0+(z1-z0)*j/nz;
      wp.push(x,height(x,z)+.32,z);wu.push(x/3,z/3);
    }
    for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
      const a=base+j*(nx+1)+i,b=a+nx+1;
      wi.push(a,b,a+1,a+1,b,b+1);
    }
    // Vertical curb faces use separate vertices for crisp top edges.
    function curb(a,b){
      const k=wp.length/3;
      for(const [v,drop] of [[a,0],[b,0],[a,.37],[b,.37]]){
        const [x,y,z]=wp.slice(v*3,v*3+3);
        wp.push(x,y-drop,z);wu.push((x+z)/3,drop/3);
      }
      wi.push(k,k+2,k+1,k+1,k+2,k+3);
    }
    const edge= CELL/2-ROAD;
    const outer=v=>Math.abs(Math.abs(v-Math.round(v/CELL)*CELL)-edge)<.001;
    for(let i=0;i<nx;i++){
      if(outer(z0))curb(base+i,base+i+1);
      const k=base+nz*(nx+1)+i;
      if(outer(z1))curb(k+1,k);
    }
    for(let j=0;j<nz;j++){
      const k=base+j*(nx+1);
      if(outer(x0))curb(k+nx+1,k);
      if(outer(x1))curb(k+nx,k+2*nx+1);
    }
  }
  const walkEdge=CELL/2-ROAD,walkInner=walkEdge-2.25;
  for(let i=-6;i<=6;i++)for(let j=-6;j<=6;j++){
    const x=i*CELL,z=j*CELL;
    if(districtAt(x,z)==="Pine Reserve")continue;
    const o=walkEdge,n=walkInner;
    paving(x-o,x+o,z-o,z-n);paving(x-o,x+o,z+n,z+o);
    paving(x-o,x-n,z-n,z+n);paving(x+n,x+o,z-n,z+n);
  }
  const wg=new T.BufferGeometry(),walkMat=matte(0xffffff,walkMap);
  wg.setAttribute("position",new T.Float32BufferAttribute(wp,3));
  wg.setAttribute("uv",new T.Float32BufferAttribute(wu,2));
  wg.setIndex(wi);wg.computeVertexNormals();walkMat.side=T.DoubleSide;
  scene.add(new T.Mesh(wg,walkMat));
  function marking(m,x,z,w,d){
    const slope=(height(x+.5,z)-height(x-.5,z));
    put(cube,m,x,height(x,z)+.127,z,w,.021,d,0,0,Math.atan(slope));
  }
  for(const r of roads)for(let j=0;j<roads.length-1;j++){
    for(const t of [14,22,30]){
      marking(yellow,r,roads[j]+t,.18,3.15);
      marking(yellow,roads[j]+t,r,3.15,.18);
    }
  }
  // Each zebra crossing spans both lanes. Stripes run parallel to traffic.
  for(const x of [-66,-22,22,66])for(const z of [-66,-22,22,66]){
    for(const side of [-1,1])for(let k=-4;k<=4;k+=1.6){
      marking(chalk,x+k,z+side*8.1,.82,2.45);
      marking(chalk,x+side*8.1,z+k,2.45,.82);
    }
  }

  function facade(frame,pane,warm){
    return matte(0xffffff,texture(256,512,(c,w,h)=>{
      c.fillStyle=frame;c.fillRect(0,0,w,h);
      for(let y=0;y<h;y+=32)for(let x=0;x<w;x+=32){
        const grad=c.createLinearGradient(x,y,x+22,y+28);
        grad.addColorStop(0,"#a5c5cf");grad.addColorStop(.55,pane);
        grad.addColorStop(1,pick(["#485f70","#718893",warm]));
        c.fillStyle=grad;c.fillRect(x+3,y+3,26,23);
        c.fillStyle="#566773";c.fillRect(x+3,y+26,26,3);
        c.fillStyle="#98a9ac";c.fillRect(x+15,y+3,2,23);
        if(rand()<.27){
          const drop=4+Math.floor(rand()*9);
          c.fillStyle=warm;c.fillRect(x+4,y+3,24,drop);
          c.fillStyle="#00000020";
          for(let l=2;l<drop;l+=3)c.fillRect(x+4,y+3+l,24,1);
        }
        c.fillStyle="#ffffff36";c.fillRect(x+3,y+3,25,1);
      }
    }));
  }
  const towers=[facade("#b6b8b0","#628ca2","#bba989"),facade("#738b98","#3f7590","#9eb4ba"),
    facade("#dacbb4","#7f9fa9","#d7bf91")];
  function siding(base){
    return matte(0xffffff,texture(192,96,c=>{
      c.fillStyle=base;c.fillRect(0,0,192,96);
      for(let y=2;y<96;y+=6){c.fillStyle="#44392922";c.fillRect(0,y,192,1);c.fillStyle="#fff4dd55";c.fillRect(0,y+1,192,1);}
      for(const x of [17,134]){
        c.fillStyle="#f6ead2";c.fillRect(x,24,41,39);c.fillStyle="#527c8e";c.fillRect(x+4,28,33,31);
        c.fillStyle="#d9e3d9";c.fillRect(x+20,28,2,31);c.fillRect(x+4,43,33,2);
      }
  // One shared evergreen mesh: wide lower boughs, notched edges and a pointed crown.
  const firGeo=(()=>{
    const verts=[],colors=[];
    function vertex(p,c){verts.push(...p);colors.push(c,c,c);}
    for(let layer=0;layer<4;layer++){
      const y=[.88,1.94,2.95,3.84][layer],r=[1.91,1.56,1.15,.77][layer];
      const rim=[],inner=[],tip=[0,y+[2.56,2.22,1.88,1.63][layer],0];
      for(let i=0;i<16;i++){
        const a=i*TAU/16+layer*.27,reach=r*(i%2?.76:1);
        rim.push([Math.cos(a)*reach,y+(i%2?.23:0),Math.sin(a)*reach]);
        inner.push([Math.cos(a)*reach*.62,y+.89,Math.sin(a)*reach*.62]);
      }
      for(let i=0;i<16;i++){
        const j=(i+1)%16,shade=.77+.06*layer+(i%2)*.05;
        for(const p of [rim[i],inner[i],rim[j],rim[j],inner[i],inner[j]])vertex(p,shade);
        for(const p of [inner[i],tip,inner[j]])vertex(p,shade+.07);
        for(const p of [[0,y+.16,0],rim[i],rim[j]])vertex(p,.5);
      }
    }
    const g=new T.BufferGeometry();
    g.setAttribute("position",new T.Float32BufferAttribute(verts,3));
    g.setAttribute("color",new T.Float32BufferAttribute(colors,3));
    g.computeVertexNormals();return g;
  })();
  const firMats=[0x316d51,0x40795b,0x538368].map(color=>
    new T.MeshLambertMaterial({color,vertexColors:true}));
      c.fillStyle="#fff1dc";c.fillRect(77,29,37,67);c.fillStyle="#755345";c.fillRect(80,32,31,64);
      c.fillStyle="#a4bdba";c.fillRect(86,39,19,22);c.fillStyle="#ebcc8b";c.fillRect(104,75,3,4);
    }));
  }
  const homes=["#d9bb91","#a2c6b5","#e0b098","#e0d5b1"].map(siding);
  const roofs=["#945e4e","#526773","#a17854"].map(base=>matte(0xffffff,texture(96,96,c=>{
    c.fillStyle=base;c.fillRect(0,0,96,96);
    c.fillStyle="#00000030";
    for(let y=0;y<96;y+=8){c.fillRect(0,y,96,1);for(let x=(y%16?8:0);x<96;x+=16)c.fillRect(x,y,1,8);}
  })));
  const shape=new T.Shape();shape.moveTo(-.5,0);shape.lineTo(.5,0);shape.lineTo(0,1);shape.closePath();
  const roofGeo=new T.ExtrudeGeometry(shape,{depth:1,bevelEnabled:false});roofGeo.translate(0,0,-.5);
  // One shared evergreen mesh: wide lower boughs, notched edges and a pointed crown.
  const firGeo=(()=>{
    const verts=[],colors=[];
    function vertex(p,c){verts.push(...p);colors.push(c,c,c);}
    for(let layer=0;layer<4;layer++){
      const y=[.88,1.94,2.95,3.84][layer],r=[1.91,1.56,1.15,.77][layer];
      const rim=[],inner=[],tip=[0,y+[2.56,2.22,1.88,1.63][layer],0];
      for(let i=0;i<16;i++){
        const a=i*TAU/16+layer*.27,reach=r*(i%2?.76:1);
        rim.push([Math.cos(a)*reach,y+(i%2?.23:0),Math.sin(a)*reach]);
        inner.push([Math.cos(a)*reach*.62,y+.89,Math.sin(a)*reach*.62]);
      }
      for(let i=0;i<16;i++){
        const j=(i+1)%16,shade=.77+.06*layer+(i%2)*.05;
        for(const p of [rim[i],inner[i],rim[j],rim[j],inner[i],inner[j]])vertex(p,shade);
        for(const p of [inner[i],tip,inner[j]])vertex(p,shade+.07);
        for(const p of [[0,y+.16,0],rim[i],rim[j]])vertex(p,.5);
      }
    }
    const g=new T.BufferGeometry();
    g.setAttribute("position",new T.Float32BufferAttribute(verts,3));
    g.setAttribute("color",new T.Float32BufferAttribute(colors,3));
    g.computeVertexNormals();return g;
  })();
  const firMats=[0x316d51,0x40795b,0x538368].map(color=>
    new T.MeshLambertMaterial({color,vertexColors:true}));
  function tree(x,z,s=1,palm=false){
    const y=height(x,z),h=s*(palm?5.9:3.6);
    put(pole,wood,x,y+h/2,z,.24*s,h,.24*s);
    if(palm)for(let i=0;i<7;i++){
      const a=i*TAU/7;put(tuft,leaves[i%3],x+Math.sin(a)*1.38*s,y+h,z+Math.cos(a)*1.38*s,.43*s,.25*s,2*s,a,.14);
    }else{
      put(firGeo,pick(firMats),x,y,z,s,s,s,rand()*TAU);
    }
    solid(x,y,z,.53*s,h,.53*s);
  }
  function home(x,z,front){
    const w=8+rand()*1.6,d=8+rand(),h=3.7+rand();
    const y=Math.max(height(x-w/2,z),height(x+w/2,z))+.22;
    const low=Math.min(height(x-w/2,z),height(x+w/2,z))-.12;
    box(stone,x,(y+low)/2,z,w+.3,y-low,d+.3);
    box(pick(homes),x,y+h/2,z,w,h,d);
    const roof=pick(roofs);
    put(roofGeo,roof,x,y+h,z,w+.9,2.2,d+.9);
    box(cream,x,y+h,z,w+.45,.18,d+.45);
    box(stone,x+w*.25,y+h+1.62,z-.9,.78,1.8,.8);
    const pz=z+front*(d/2+.72);
    box(sandPath,x,y+.12,pz,4.2,.24,1.7);box(roof,x,y+2.7,pz,4.5,.21,1.95);
    for(const side of [-1,1])box(cream,x+side*1.86,y+1.42,pz+front*.65,.18,2.42,.18);
    solid(x,low,z,w,h+y-low+2.22,d);solid(x,y,pz,4.4,2.8,1.9);
  }
  const towerGlass=matte(0x587783),fountainMat=matte(0x64cbd0);
  const lobby=matte(0xffffff,texture(256,96,c=>{
    c.fillStyle="#435865";c.fillRect(0,0,256,96);
    for(let i=0;i<8;i++){
      const x=32*i,g=c.createLinearGradient(0,10,0,80);
      g.addColorStop(0,"#9ab8bd");g.addColorStop(.55,"#657e86");g.addColorStop(1,"#465963");
      c.fillStyle=g;c.fillRect(x+2,12,28,73);
      c.fillStyle="#adbaa9";c.fillRect(x+2,38,28,2);
      if(i===3||i===4){c.fillStyle="#e4d6bb";c.fillRect(x+(i===3?23:6),49,3,14);}
    }
  }));
  function tower(x,z,w,d,h){
    const y=Math.max(height(x-w/2,z),height(x+w/2,z))+.15;
    const low=Math.min(height(x-w/2,z),height(x+w/2,z))-.1;
    box(stone,x,(low+y)/2,z,w+.3,y-low,d+.3);
    box(pick(towers),x,y+h/2,z,w,h,d);
    box(lobby,x,y+1.75,z,w+.42,3.5,d+.42);
    const accent=pick(trim);
    box(accent,x,y+3.72,z,w+1.35,.34,d+1.35);
    box(cream,x,y+h+.22,z,w+.76,.44,d+.76);
    box(towerGlass,x,y+h+1.35,z,w*.58,2.3,d*.52);
    box(iron,x,y+h+2.65,z,w*.61,.32,d*.55);
    for(const s of [-1,1]){
      box(stone,x+s*(w/2+.17),y+(h+4)/2,z,.34,h-4,d*.84);
      box(accent,x,y+3.97,z+s*(d/2+.69),w*.64,.20,1.35);
    }
    solid(x,low,z,w+.5,h+y-low+2,d+.5);
  }
  function districtAt(x,z){
    if(coast(x,z)>.87)return "Island Beach";
    if(z<-293&&x>35&&x<232)return "Summit Ridge";
    if((x<-127&&z>90)||Math.max(Math.abs(x),Math.abs(z))>300)return "Pine Reserve";
    if(Math.max(Math.abs(x),Math.abs(z))<21)return "Fountain Park";
    if(x>125)return "Ridge Heights";
    if(Math.max(Math.abs(x),Math.abs(z))<114||x<-209)return "Garden Quarter";
    return "Downtown";
  }
  const parkY=height(0,0);
  for(let i=-6;i<=6;i++)for(let j=-6;j<=6;j++){
    const x=i*CELL,z=j*CELL,district=districtAt(x,z),y=height(x,z);
    if(district==="Fountain Park"){
      box(grass,0,y+.1,0,31.6,.2,31.6);
      box(sandPath,0,y+.21,0,31.6,.06,4);box(sandPath,0,y+.22,0,4,.06,31.6);
      put(pole,cream,0,y+.53,0,4.18,.65,4.18);put(pole,fountainMat,0,y+.89,0,3.84,.08,3.84);
      solid(0,y,0,7.9,1,7.9);
      for(const dx of [-10,10])for(const dz of [-10,10]){
        tree(dx,dz,1.16);box(wood,dx,y+.71,dz*.66,3.1,.2,.83);
        box(wood,dx,y+1.13,dz*.66+.34,3.1,.63,.14);
        for(const s of [-1,1])box(iron,dx+s,y+.42,dz*.66,.2,.57,.64);
        for(let f=0;f<10;f++)put(tuft,pick(trim),dx+(rand()-.5)*4,y+.4,dz+(rand()-.5)*3,.23,.23,.23);
      }
    }else if(district==="Pine Reserve"){
      for(let t=0;t<12;t++)tree(x+(rand()-.5)*26,z+(rand()-.5)*26,.8+rand()*.7);
    }else if(district==="Downtown"){
      box(stone,x,y+.065,z,32,.13,32);
      if((i+j)%3===0)tower(x,z,18+rand()*4,19+rand()*3,30+rand()*43);
      else for(const dx of [-7.35,7.35])tower(x+dx,z,10.5+rand(),17+rand()*3,19+rand()*40);
      tree(x+12.7,z+12.7,.85);
    }else{
      if(x<130)box(grass,x,y+.06,z,30,.12,30);
      if(x>130){home(x-7,z-7,-1);home(x+7,z+7,1);tree(x-10,z+9,1);}
      else for(const dx of [-7.4,7.4])for(const dz of [-7.2,7.2])home(x+dx,z+dz,Math.sign(dz));
      tree(x+13.3,z,.74);
    }
  }
  for(let i=0;i<790;i++){
    const x=rand()*800-400,z=rand()*800-400,d=coast(x,z);
    if(Math.max(Math.abs(x),Math.abs(z))>299&&d<.845&&height(x,z)<44)
      tree(x,z,.8+rand()*.85);
  }
  for(let i=0;i<100;i++){
    const a=i*TAU/100,x=Math.cos(a),z=Math.sin(a);
    const r=.906/coast(x,z),px=x*r,pz=z*r;
    tree(px,pz,.83+rand()*.35,true);
    if(i%3===0){
      const ux=x*(r+12),uz=z*(r+12),uy=height(ux,uz);
      put(pole,wood,ux,uy+1.2,uz,.07,2.4,.07);put(oval,pick(trim),ux,uy+2.5,uz,1.7,.44,1.7);
      box(cream,ux+.8,uy+.08,uz+1.2,.95,.1,2.3,a);
    }
  }
  for(const {g,m,items} of batches.values()){
    const mesh=new T.InstancedMesh(g,m,items.length);
    items.forEach((matrix,i)=>mesh.setMatrixAt(i,matrix));mesh.computeBoundingSphere();scene.add(mesh);
  }
  batches.clear();

  // Continuous rounded rectangle, sampled by distance. The last arc joins the first straight.
  function circuit(left,right,top,bottom,r=5.8){
    const parts=[];let length=0;
  const archGeo=new T.TorusGeometry(.448,.055,6,20,PI);
  archGeo.rotateY(PI/2); // Upper half of the wheel opening in the YZ plane.
  const lensRed=new T.MeshBasicMaterial({color:0xff5949});
  function windowPost(parent,paint,x1,y1,z1,x2,y2,z2){
    const axis=V(x2-x1,y2-y1,z2-z1);
    const post=part(parent,cube,paint,(x1+x2)/2,(y1+y2)/2,(z1+z2)/2,
      .069,axis.length(),.078);
    post.quaternion.setFromUnitVectors(V(0,1,0),axis.normalize());
  }
    function segment(len,fn){parts.push({start:length,end:length+len,fn});length+=len;}
    function line(x,z,dx,dz,len){segment(len,(s,out)=>{out.x=x+dx*s;out.z=z+dz*s;out.yaw=Math.atan2(dx,dz);});}
    function arc(x,z,a){segment(r*PI/2,(s,out)=>{
      const b=a+s/r;out.x=x+r*Math.cos(b);out.z=z+r*Math.sin(b);out.yaw=-b;
    });}
    line(left+r,top,1,0,right-left-2*r);arc(right-r,top+r,-PI/2);
    line(right,top+r,0,1,bottom-top-2*r);arc(right-r,bottom-r,0);
    line(right-r,bottom,-1,0,right-left-2*r);arc(left+r,bottom-r,PI/2);
    line(left,bottom-r,0,-1,bottom-top-2*r);arc(left+r,top+r,PI);
    return {length,sample(s,out){s=((s%length)+length)%length;
      const p=parts.find(v=>s<v.end)||parts[0];p.fn(s-p.start,out);}};
  }

  function shell(rows){
    const verts=[],idx=[],n=20;
    const f=x=>Math.sign(x)*Math.abs(x)**.57;
    for(const [z,w,b,t] of rows)for(let i=0;i<n;i++){
      const a=i*TAU/n;verts.push(w*f(Math.cos(a)),(b+t)/2+(t-b)*.5*f(Math.sin(a)),z);
    }
    for(let j=0;j<rows.length-1;j++)for(let i=0;i<n;i++){
      const a=j*n+i,b=j*n+(i+1)%n;idx.push(a,b,b+n,a,b+n,a+n);
    }
    const end=(rows.length-1)*n;
    for(let i=1;i<n-1;i++)idx.push(0,i+1,i,end,end+i,end+i+1);
    const g=new T.BufferGeometry();g.setAttribute("position",new T.Float32BufferAttribute(verts,3));
    g.setIndex(idx);g.computeVertexNormals();return g;
  }
  const bodyGeo=shell([[-2.27,.78,.45,.79],[-2.06,.99,.41,.98],[-1.43,1.06,.38,1.02],
    [-.2,1.01,.38,.94],[1.48,1.01,.4,.88],[2.12,.88,.46,.76],[2.26,.71,.51,.68]]);
  const canopy=shell([[-1.72,.7,.9,.97],[-1.17,.79,.91,1.27],[-.7,.76,.92,1.52],
    [-.19,.73,.93,1.58],[.27,.74,.92,1.49],[.99,.82,.89,.96]]);
  const topSkin=shell([[-1.3,.53,1.18,1.22],[-.7,.67,1.48,1.56],[-.19,.66,1.55,1.6],[.17,.61,1.49,1.55]]);
  const rubber=matte(0x22282b),chrome=finish(0xc5ccca,.25,.4),glass=finish(0x345566,.2,.32);
  const lamp=new T.MeshBasicMaterial({color:0xffefc4});
  const hub=matte(0xffffff,texture(96,96,c=>{
    c.fillStyle="#272c30";c.fillRect(0,0,96,96);
    const disk=(r,color)=>{c.fillStyle=color;c.beginPath();c.arc(48,48,r,0,TAU);c.fill();};
    disk(37,"#929e9f");disk(33,"#343e45");disk(25,"#626f72");
    c.save();c.translate(48,48);c.fillStyle="#d6dcd6";
    for(let i=0;i<10;i++){c.fillRect(-1.8,-32,3.6,31);c.rotate(TAU/10);}c.restore();disk(8,"#a8b5b7");
  }));
  const tire=new T.CylinderGeometry(.4,.4,.28,20);tire.rotateZ(PI/2);
  const wheelMats=[rubber,hub,hub];
  const shadowGeo=new T.PlaneGeometry(3.4,5.7);shadowGeo.rotateX(-PI/2);
  const shadowMat=new T.MeshBasicMaterial({transparent:true,depthWrite:false,map:texture(64,64,c=>{
    const g=c.createRadialGradient(32,32,1,32,32,32);
    g.addColorStop(0,"#16242b88");g.addColorStop(.72,"#16242b4a");g.addColorStop(1,"#16242b00");
    c.fillStyle=g;c.fillRect(0,0,64,64);
  })});
  function part(parent,g,m,x,y,z,w=1,h=1,d=1){
    const mesh=new T.Mesh(g,m);mesh.position.set(x,y,z);mesh.scale.set(w,h,d);parent.add(mesh);return mesh;
  }
  const archGeo=new T.TorusGeometry(.448,.055,6,20,PI);
  archGeo.rotateY(PI/2); // Upper half of the wheel opening in the YZ plane.
  const lensRed=new T.MeshBasicMaterial({color:0xff5949});
  function windowPost(parent,paint,x1,y1,z1,x2,y2,z2){
    const axis=V(x2-x1,y2-y1,z2-z1);
    const post=part(parent,cube,paint,(x1+x2)/2,(y1+y2)/2,(z1+z2)/2,
      .069,axis.length(),.078);
    post.quaternion.setFromUnitVectors(V(0,1,0),axis.normalize());
  }
  function car(color,hero=false){
    const root=new T.Group(),body=new T.Group(),paint=finish(color,.25,.31);
    const tail=new T.MeshBasicMaterial({color:0xa72b29}),wheels=[],lamps=[];
    root.add(body);scene.add(root);
    part(root,shadowGeo,shadowMat,0,.035,0);
    part(body,bodyGeo,paint,0,0,0);part(body,canopy,glass,0,0,0);part(body,topSkin,paint,0,0,0);
    part(body,cube,tail,0,.76,-2.25,1.55,.079,.055);
    part(body,cube,rubber,0,.51,-2.2,1.57,.13,.12);
    if(hero){
      part(body,cube,cream,0,.62,-2.275,.45,.13,.028);
      part(body,cube,rubber,0,.57,2.19,1.25,.105,.13);
      for(let i=0;i<6;i++)part(body,cube,rubber,0,.998-i*.008,-1.64-i*.063,1,.024,.025);
      part(body,cube,rubber,0,.443,2.10,1.77,.074,.32);
      part(body,cube,rubber,0,.423,-2.08,1.81,.095,.34);
      for(const s of [-1,1]){
        part(body,cube,rubber,s*.59,.974,-1.93,.075,.25,.13);
        part(body,cube,lensRed,s*.71,.79,-2.237,.18,.066,.075);
        part(body,cube,chrome,s*.71,.891,2.015,.24,.035,.073);
        part(body,cube,rubber,s*1.006,.455,0,.093,.12,1.91);
        part(body,cube,paint,s*1.027,.529,0,.077,.054,1.86);
        windowPost(body,paint,s*.788,.954,.92,s*.68,1.485,.16);
        windowPost(body,rubber,s*.813,.96,-.44,s*.73,1.54,-.49);
        windowPost(body,paint,s*.76,.952,-1.55,s*.69,1.47,-.76);
        for(const wz of [-1.39,1.38])part(body,archGeo,paint,s*1.084,.4,wz);
      }
      part(body,cube,paint,0,1.118,-1.96,1.88,.083,.32);
    }
    for(const s of [-1,1]){
      part(body,oval,paint,s*.79,.85,1.42,.25,.205,.66);
      lamps.push(part(body,oval,lamp,s*.785,.925,1.923,.16,.12,.106));
      if(hero){
        part(body,oval,paint,s*.995,1.11,.51,.15,.085,.165);
        part(body,cube,chrome,s*1.008,.89,-.43,.032,.043,.18);
        part(body,oval,chrome,s*.61,.47,-2.2,.108,.071,.13);
      }
      for(const z of [-1.39,1.38]){
        const pivot=new T.Group();pivot.position.set(s*.985,.4,z);root.add(pivot);
        wheels.push({pivot,mesh:part(pivot,tire,wheelMats,0,0,0),front:z>0});
      }
    }
    return {root,body,tail,wheels,lamps};
  }
  const player=car(0x08090a,true),traffic=[];
  function roadY(x,z){
    const inside=Math.abs(x)<=EXT+ROAD&&Math.abs(z)<=EXT+ROAD;
    const lane=v=>Math.abs(v-(Math.round((v-22)/44)*44+22))<ROAD;
    return height(x,z)+(inside&&(lane(x)||lane(z))?.11:.025);
  }
  // Nearby detail: one pooled mesh, no alpha sorting, shadows or per-blade animation.
  const bladeGeo=new T.BufferGeometry();
  bladeGeo.setAttribute("position",new T.Float32BufferAttribute([
    -.12,0,0,-.05,.33,.04,-.02,0,0,
    0,0,-.08,.07,.42,-.02,0,0,.07,
    .02,0,.04,.21,.28,.08,.13,0,.04
  ],3));
  const bladeMat=new T.MeshBasicMaterial({color:0x85a75e,side:T.DoubleSide});
  const blades=new T.InstancedMesh(bladeGeo,bladeMat,49*24);
  blades.instanceMatrix.setUsage(T.DynamicDrawUsage);blades.frustumCulled=false;
  blades.count=0;scene.add(blades);
  // Dawn birds: one instanced flock circling above the city, wings flap via Y-scale.
  const birdGeo=new T.BufferGeometry();
  birdGeo.setAttribute("position",new T.Float32BufferAttribute([
    0,0,.24,-.9,.17,-.14,-.13,0,-.12,
    0,0,.24,.13,0,-.12,.9,.17,-.14
  ],3));
  birdGeo.computeVertexNormals();
  const birds=new T.InstancedMesh(birdGeo,new T.MeshBasicMaterial({color:0x39444a,side:T.DoubleSide}),26);
  birds.frustumCulled=false;scene.add(birds);
  const flock=Array.from({length:26},()=>({a:rand()*TAU,r:55+rand()*130,y:44+rand()*30,s:.35+rand()*.5,w:rand()*TAU}));
  const birdPose=new T.Object3D();let birdT=0;
  let patchX=Infinity,patchZ=Infinity;
  function refreshGrass(p){
    const bx=Math.floor(p.x/8),bz=Math.floor(p.z/8);
    if(bx===patchX&&bz===patchZ)return;
    patchX=bx;patchZ=bz;let count=0;
    for(let i=bx-3;i<=bx+3;i++)for(let j=bz-3;j<=bz+3;j++){
      grassSeed=(Math.imul(i,73856093)^Math.imul(j,19349663)^517)>>>0;
      for(let k=0;k<24;k++){
        const x=(i+grassRand())*8,z=(j+grassRand())*8;
        const lx=Math.abs(x-Math.round(x/CELL)*CELL),lz=Math.abs(z-Math.round(z/CELL)*CELL);
        const city=Math.abs(x)<=EXT+ROAD&&Math.abs(z)<=EXT+ROAD;
        if(city&&(lx>=CELL/2-ROAD-.35||lz>=CELL/2-ROAD-.35))continue;
        const y=height(x,z);
        if(y>24||coast(x,z)>.858)continue;
        const area=districtAt(x,z);
        if(city&&area!=="Pine Reserve"&&Math.max(lx,lz)>walkInner-.22)continue;
        if(city&&(area==="Downtown"||(area==="Fountain Park"&&(lx<2.2||lz<2.2))))continue;
        if(near(x,z,.2,b=>x>b.min.x-.2&&x<b.max.x+.2&&z>b.min.z-.2&&z<b.max.z+.2))continue;
        const lawn=city&&lx<15&&lz<15&&Math.round(x/CELL)*CELL<130&&area!=="Pine Reserve";
        pose.position.set(x,y+(area==="Fountain Park"?.2:lawn?.12:0)-.025,z);
        pose.rotation.set(0,grassRand()*TAU,0);
        pose.scale.setScalar(.68+grassRand()*.65);pose.updateMatrix();
        blades.setMatrixAt(count++,pose.matrix);
      }
    }
    blades.count=count;blades.instanceMatrix.needsUpdate=true;
  }
  function orient(root,yaw){
    const p=root.position,sx=(height(p.x+.5,p.z)-height(p.x-.5,p.z));
    const sz=(height(p.x,p.z+.5)-height(p.x,p.z-.5));
    root.rotation.set(-Math.atan(sx*Math.sin(yaw)+sz*Math.cos(yaw)),yaw,
      Math.atan(sx*Math.cos(yaw)-sz*Math.sin(yaw)),"YXZ");
  }
  for(const [l,r,t,b,count] of [
    [-22,22,-22,22,3],[-66,66,-66,66,4],[-154,154,-110,110,4],
    [-242,242,-198,198,5],[-286,286,-286,286,6],[-110,110,-242,242,4]
  ]){
    const route=circuit(l-2.7,r+2.7,t-2.7,b+2.7);
    for(let i=0;i<count;i++){
      const n=car(pick([0x4f8e9b,0xdba952,0xa2b3c2,0x748f73,0xd6c8b7]));
      Object.assign(n,{route,s:route.length*(i+.18)/count,speed:8,cruise:9+rand()*5,pose:{}});
      route.sample(n.s,n.pose);
      n.root.position.set(n.pose.x,roadY(n.pose.x,n.pose.z),n.pose.z);orient(n.root,n.pose.yaw);
      traffic.push(n);
    }
  }

  const drops=new Float32Array(112*3),sprayGeo=new T.BufferGeometry();
  sprayGeo.setAttribute("position",new T.BufferAttribute(drops,3).setUsage(T.DynamicDrawUsage));
  const spray=new T.Points(sprayGeo,new T.PointsMaterial({color:0xe6ffff,size:.15}));
  spray.frustumCulled=false;scene.add(spray);

  // Only a faint optical ghost, and only when the sun itself is visible.
  const flare=document.createElement("div");flare.className="sun-ghost";game.append(flare);
  const projectedSun=V(),camDir=V(),sunRay=new T.Ray(),sunHit=V();

  const district=document.createElement("div");district.className="district";hud.insertBefore(district,status);
  const settings=document.createElement("button");settings.type="button";settings.id="settings";settings.textContent="⚙";settings.title="Settings";
  settings.onclick=()=>{const p=$("#settings-panel");const open=!p.classList.contains("open");p.classList.toggle("open",open);settings.setAttribute("aria-expanded",String(open));};
  game.append(settings);
  const panel=document.createElement("div");panel.id="settings-panel";panel.innerHTML=`
    <button class="close" aria-label="Close settings">&times;</button>
    <h2>Settings</h2>
    <label>Resolution</label>
    <select id="res"><option value="auto">Auto</option><option value="1">720p</option><option value="1.5">1080p</option><option value="2">1440p</option><option value="2.5">2K</option><option value="4">4K</option></select>
    <label>Model quality</label>
    <select id="quality"><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select>
    <button class="ok" id="settings-ok">Apply</button>
  `;
  game.append(panel);
  panel.querySelector(".close").onclick=()=>{panel.classList.remove("open");settings.setAttribute("aria-expanded","false");};
  const resSel=panel.querySelector("#res"), qualSel=panel.querySelector("#quality"), ok=panel.querySelector("#settings-ok");
  ok.onclick=()=>{
    const autoDpr=Math.min(devicePixelRatio||1,touch.matches?1.45:1.9);
    const baseDpr=resSel.value==="auto"?autoDpr:(parseFloat(resSel.value)||1);
    const qualityScale=qualSel.value==="high"?1:qualSel.value==="medium"?.78:.56;
    const dpr=Math.min(4,Math.max(.5,baseDpr*qualityScale));
    renderer.setPixelRatio(dpr);
    renderer.setSize(game.clientWidth,game.clientHeight,false);
    camera.aspect=game.clientWidth/Math.max(1,game.clientHeight);
    camera.updateProjectionMatrix();
    panel.classList.remove("open");settings.setAttribute("aria-expanded","false");
  };
  const mapButton=document.createElement("button");mapButton.type="button";mapButton.className="radar";
  mapButton.setAttribute("aria-label","Expand island minimap");mapButton.setAttribute("aria-expanded","false");
  const mapCanvas=document.createElement("canvas");mapCanvas.width=mapCanvas.height=440;
  mapButton.append(mapCanvas);game.append(mapButton);
  const legend=document.createElement("span");legend.textContent="N ↑  ·  ISLAND MAP";mapButton.append(legend);
  mapButton.onclick=()=>{
    const expanded=mapButton.classList.toggle("large");
    mapButton.setAttribute("aria-expanded",String(expanded));
    mapButton.setAttribute("aria-label",expanded?"Shrink island minimap":"Expand island minimap");
  };
  const atlas=document.createElement("canvas");atlas.width=atlas.height=440;
  const ac=atlas.getContext("2d"),mc=mapCanvas.getContext("2d");
  const scale=440/910,px=x=>220+x*scale;
  const image=ac.createImageData(440,440);
  const palette={
    water:[46,108,132],beach:[221,199,153],park:[88,146,98],forest:[66,117,86],
    ridge:[153,146,120],home:[153,168,146],city:[146,155,157]
  };
  for(let j=0;j<440;j++)for(let i=0;i<440;i++){
    const x=(i-220)/scale,z=(j-220)/scale,area=districtAt(x,z);
    const c=coast(x,z)>.987?palette.water:area==="Island Beach"?palette.beach:
      area==="Pine Reserve"?palette.forest:area==="Summit Ridge"?palette.ridge:
      area==="Downtown"?palette.city:area==="Fountain Park"?palette.park:palette.home;
    const o=4*(j*440+i);image.data[o]=c[0];image.data[o+1]=c[1];image.data[o+2]=c[2];image.data[o+3]=255;
  }
  ac.putImageData(image,0,0);ac.strokeStyle="#647279";ac.lineWidth=4;
  ac.beginPath();for(const r of roads){
    ac.moveTo(px(r),px(-EXT));ac.lineTo(px(r),px(EXT));ac.moveTo(px(-EXT),px(r));ac.lineTo(px(EXT),px(r));
  }ac.stroke();
  ac.fillStyle="#f7cd72";ac.beginPath();ac.arc(220,220,4.5,0,TAU);ac.fill();

  const keys=new Set(),holds=new Map();
  const modes=[["Chase",10,3.95,3.1],["Far",16.8,7,4.8],["Hood",-1.13,1.46,25],["Top",5,31,1]];
  let speed=0,steer=0,yaw=0,camYaw=0,mode=0,boost=false,lights=true;
  let drag=null,az=0,elev=0,returnDelay=0;
  function release(){
    if(!drag)return;
    const id=drag.id;drag=null;
    if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
    canvas.style.cursor="";returnDelay=.7;
  }
  function center(){release();az=elev=returnDelay=0;camYaw=yaw;}
  function reset(){
    player.root.position.set(19.3,roadY(19.3,-15),-15);player.body.rotation.set(0,0,0);
    yaw=speed=steer=0;orient(player.root,yaw);boost=false;center();
  }
  function action(k){
    if(k==="r")reset();
    if(k==="c"){mode=(mode+1)%4;center();}
    if(k==="h"){lights=!lights;player.lamps.forEach(l=>l.visible=lights);}
    if(k==="m")mapButton.click();
  }
  const mapped={ArrowUp:"w",ArrowDown:"s",ArrowLeft:"a",ArrowRight:"d"," ":"space",Shift:"shift"};
  const valid=new Set(["w","a","s","d","space","shift","c","r","h","m"]);
  window.addEventListener("keydown",e=>{
    const k=mapped[e.key]||e.key.toLowerCase();if(!valid.has(k)||e.ctrlKey||e.metaKey||e.altKey)return;
    e.preventDefault();keys.add(k);if(!e.repeat)action(k);
  });
  window.addEventListener("keyup",e=>keys.delete(mapped[e.key]||e.key.toLowerCase()));
  canvas.addEventListener("contextmenu",e=>e.preventDefault());
  canvas.addEventListener("pointerdown",e=>{
    if(drag||mode===2||(e.pointerType!=="touch"&&e.button!==2))return;
    e.preventDefault();canvas.setPointerCapture(e.pointerId);drag={id:e.pointerId,x:e.clientX,y:e.clientY};
    canvas.style.cursor="grabbing";
  });
  canvas.addEventListener("pointermove",e=>{
    if(!drag||drag.id!==e.pointerId)return;
    if(e.pointerType==="mouse"&&!(e.buttons&2)){release();return;}
    const gain=TAU/Math.max(550,canvas.clientWidth);az=wrap(az-(e.clientX-drag.x)*gain);
    elev=clamp(elev+(e.clientY-drag.y)*gain*.73,-1.3,1.3);drag.x=e.clientX;drag.y=e.clientY;
  });
  for(const ev of ["pointerup","pointercancel","lostpointercapture"])
    canvas.addEventListener(ev,e=>{if(drag?.id===e.pointerId)release();});
  const cb=document.createElement("button");cb.className="camera-button";cb.textContent="Camera";
  controls.append(cb);cb.onclick=()=>action("c");
  for(const b of controls.querySelectorAll("[data-key]")){
    b.addEventListener("pointerdown",e=>{
      e.preventDefault();b.setPointerCapture(e.pointerId);holds.set(e.pointerId,b.dataset.key);b.classList.add("pressed");
    });
    for(const ev of ["pointerup","pointercancel","lostpointercapture"])b.addEventListener(ev,e=>{
      holds.delete(e.pointerId);if(![...holds.values()].includes(b.dataset.key))b.classList.remove("pressed");
    });
  }
  const sync=()=>{controls.hidden=!touch.matches;};sync();touch.addEventListener?.("change",sync);
  function clear(){keys.clear();holds.clear();release();controls.querySelectorAll(".pressed").forEach(b=>b.classList.remove("pressed"));}
  window.addEventListener("blur",clear);document.addEventListener("visibilitychange",()=>{if(document.hidden)clear();});
  function down(k){if(keys.has(k))return true;for(const v of holds.values())if(v===k)return true;return false;}
  function blocked(x,z){
    return coast(x,z)>.98||near(x,z,1.5,b=>{
      const dx=x-clamp(x,b.min.x,b.max.x),dz=z-clamp(z,b.min.z,b.max.z);
      return dx*dx+dz*dz<2.12;
    });
  }
  function wheels(c,v,turn,dt){
    for(const w of c.wheels){if(w.front)w.pivot.rotation.y=turn;w.mesh.rotation.x=(w.mesh.rotation.x+v*dt/.4)%TAU;}
  }
  function drive(dt){
    const p=player.root.position,t=Number(down("w"))-Number(down("s"));
    const hand=down("space"),sand=coast(p.x,p.z)>.87;
    boost=t>0&&down("shift")&&!sand&&!hand;
    const brake=hand||t*speed<0,target=hand?0:t<0?-14:t>0?(sand?23:boost?54:40):0;
    const a=hand?39:brake?34:t?(boost?30:21):sand?12:7,old=speed;
    speed+=clamp(target-speed,-a*dt,a*dt);
    steer=damp(steer,Number(down("d"))-Number(down("a")),9,dt);
    yaw=wrap(yaw-steer*(hand?1.96:1.47)*clamp(speed/8,-1,1)*dt);
    const x=p.x+Math.sin(yaw)*speed*dt,z=p.z+Math.cos(yaw)*speed*dt;
    if(blocked(x,z))speed*=-.21;else{p.x=x;p.z=z;}
    p.y=roadY(p.x,p.z);orient(player.root,yaw);
    const roll=steer*clamp(speed*Math.abs(speed)/850,-1,1);
    player.body.rotation.z=damp(player.body.rotation.z,-roll*.075,6,dt);
    const accel=(speed-old)/Math.max(dt,.001);
    player.body.rotation.x=damp(player.body.rotation.x,clamp(-accel*.0018,-.055,.075),6.5,dt);
    player.tail.color.setHex(brake?0xff4738:0xa72b29);wheels(player,speed,-steer*.47,dt);
    for(const n of traffic){
      const q=n.root.position,fx=Math.sin(n.pose.yaw),fz=Math.cos(n.pose.yaw);
      let room=Infinity;
      function sense(v){
        const dx=v.x-q.x,dz=v.z-q.z,ahead=dx*fx+dz*fz;
        if(ahead>0&&ahead<25&&Math.abs(dx*fz-dz*fx)<2.35)room=Math.min(room,Math.max(0,ahead-5.2));
      }
      sense(p);
      for(const other of traffic)if(other!==n){
        if(other.route===n.route){
          const gap=(other.s-n.s+n.route.length)%n.route.length;
          room=Math.min(room,Math.max(0,gap-5.5));
        }else sense(other.root.position);
      }
      const desired=Math.min(n.cruise,room*1.35,Math.sqrt(10*room));
      const prior=n.speed;n.speed+=clamp(desired-n.speed,-10*dt,4*dt);
      const ds=Math.min(room,n.speed*dt);
      n.s=(n.s+ds)%n.route.length;
      const lastYaw=n.pose.yaw;n.route.sample(n.s,n.pose);
      q.set(n.pose.x,roadY(n.pose.x,n.pose.z),n.pose.z);orient(n.root,n.pose.yaw);
      n.tail.color.setHex(n.speed<prior-.001||n.speed<.3?0xff493a:0xa72b29);
      wheels(n,n.speed,ds>.001?clamp(wrap(n.pose.yaw-lastYaw)*2.7/ds,-.45,.45):0,dt);
      const dx=p.x-q.x,dz=p.z-q.z,len=Math.hypot(dx,dz);
      if(len<2.6){
        const x2=p.x+(len>.001?dx/len:-fx)*(2.6-len),z2=p.z+(len>.001?dz/len:-fz)*(2.6-len);
        if(!blocked(x2,z2)){p.x=x2;p.z=z2;p.y=roadY(x2,z2);}
        speed*=.53;n.speed=0;
      }
    }
  }
  const pivot=V(),eye=V(),aim=V(),hit=V(),ray=new T.Ray(),padded=new T.Box3();
  function follow(dt){
    const [,back,h,lead]=modes[mode],p=player.root.position;
    if(!drag){returnDelay=Math.max(0,returnDelay-dt);if(!returnDelay){az=damp(az,0,4.4,dt);elev=damp(elev,0,4.4,dt);}}
    camYaw=wrap(camYaw+wrap(yaw-camYaw)*(1-Math.exp(-11*dt)));
    pivot.copy(p);pivot.y+=1.05;
    if(mode===2){
      eye.set(p.x-Math.sin(yaw)*back,p.y+h,p.z-Math.cos(yaw)*back);
      const x=p.x+Math.sin(yaw)*lead,z=p.z+Math.cos(yaw)*lead;
      aim.set(x,height(x,z)+1.1,z);
    }else{
      const a=camYaw+az,r=Math.hypot(back,h-1.05),pitch=clamp(Math.atan2(h-1.05,back)+elev,.04,1.49);
      eye.set(p.x-Math.sin(a)*r*Math.cos(pitch),pivot.y+r*Math.sin(pitch),p.z-Math.cos(a)*r*Math.cos(pitch));
      eye.y=Math.max(eye.y,height(eye.x,eye.z)+.55);
      const l=lead*(1-clamp(Math.abs(az)+Math.abs(elev),0,1));
      const x=p.x+Math.sin(camYaw)*l,z=p.z+Math.cos(camYaw)*l;
      aim.set(x,pivot.y+height(x,z)-height(p.x,p.z),z);
      ray.origin.copy(pivot);ray.direction.subVectors(eye,pivot);
      let dist=ray.direction.length();ray.direction.normalize();
      near(p.x,p.z,r+1,b=>{
        padded.copy(b).expandByScalar(.22);
        if(ray.intersectBox(padded,hit))dist=Math.min(dist,Math.max(.4,pivot.distanceTo(hit)-.14));
        return false;
      });ray.at(dist,eye);
    }
    birdT+=dt;
    for(let i=0;i<flock.length;i++){
      const b=flock[i],a=b.a+birdT*b.s*.16;
      birdPose.position.set(Math.cos(a)*b.r,b.y+Math.sin(birdT*1.7+b.w)*2.4,Math.sin(a)*b.r);
      birdPose.rotation.set(0,-a+PI/2,Math.sin(birdT*9+b.w)*.45);
      birdPose.scale.set(1,.15+Math.abs(Math.sin(birdT*11+b.w))*.95,1);
      birdPose.updateMatrix();birds.setMatrixAt(i,birdPose.matrix);
    }
    birds.instanceMatrix.needsUpdate=true;
    camera.position.copy(eye);
    const rumble=(boost?.07:.02)*clamp((Math.abs(speed)-26)/28,0,1);
    if(rumble>.001){camera.position.x+=Math.sin(birdT*61)*rumble;camera.position.y+=Math.sin(birdT*47)*rumble*.6;}
    camera.lookAt(aim);sky.position.copy(eye);
    const f=damp(camera.fov,boost&&mode===0?68:62,5,dt);
    if(Math.abs(camera.fov-f)>.001){camera.fov=f;camera.updateProjectionMatrix();}
  }
  function updateOverlay(){
    const p=player.root.position;
    district.textContent=districtAt(p.x,p.z);
    status.textContent=`${Math.round(Math.abs(speed)*3.6)} km/h · ${modes[mode][0]}${boost?" · Nitro":""} · Grass 3`;
    mc.drawImage(atlas,0,0);mc.fillStyle="#eff6e6";
    for(const n of traffic){const q=n.root.position;mc.beginPath();mc.arc(px(q.x),px(q.z),2,0,TAU);mc.fill();}
    mc.save();mc.translate(px(p.x),px(p.z));mc.rotate(PI-yaw);mc.beginPath();
    mc.moveTo(0,-13);mc.lineTo(8,9);mc.lineTo(0,6);mc.lineTo(-8,9);mc.closePath();
    mc.fillStyle="#63deff";mc.strokeStyle="#173642";mc.lineWidth=3;mc.fill();mc.stroke();mc.restore();
    camera.updateMatrixWorld();camera.getWorldDirection(camDir);
    projectedSun.copy(camera.position).addScaledVector(sunDir,700).project(camera);
    let visible=camDir.dot(sunDir)>.65&&Math.abs(projectedSun.x)<.97&&Math.abs(projectedSun.y)<.95;
    if(visible){
      sunRay.origin.copy(camera.position);sunRay.direction.copy(sunDir);
      visible=!near(camera.position.x,camera.position.z,150,b=>Boolean(sunRay.intersectBox(b,sunHit)));
      if(visible)for(let d=6;d<240;d+=8){
        sunRay.at(d,sunHit);if(height(sunHit.x,sunHit.z)>sunHit.y){visible=false;break;}
      }
    }
    flare.style.opacity=visible?".28":"0";
    if(visible){flare.style.left=`${50-projectedSun.x*17}%`;flare.style.top=`${50+projectedSun.y*17}%`;}
  }
  $(".help").textContent="WASD drive · Right-drag look · C camera · M map · Shift nitro · Space brake · R reset";
  function resize(){
    const w=Math.max(1,game.clientWidth),h=Math.max(1,game.clientHeight);
    renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();
  }
  window.addEventListener("resize",resize);if(window.ResizeObserver)new ResizeObserver(resize).observe(game);
  reset();resize();follow(0);updateOverlay();
  let running=true,last=performance.now(),time=0,hudClock=0;
  canvas.addEventListener("webglcontextlost",e=>{
    e.preventDefault();running=false;clear();fail(new Error("Graphics context lost. Reload the preview to restart."));
  });
  function frame(now){
    if(!running)return;
    try{
      const dt=clamp((now-last)/1000,0,.06);last=now;time+=dt;
      if(dt>0){const steps=Math.ceil(dt*75);for(let i=0;i<steps;i++)drive(dt/steps);}
      refreshGrass(player.root.position);
      follow(dt);water.material.uniforms.time.value=time;
      for(let i=0;i<112;i++){
        const u=(time*.82+i%14/14)%1,a=Math.floor(i/14)*TAU/8;
        drops[i*3]=Math.sin(a)*u*2.7;drops[i*3+1]=parkY+.96+8.9*u*(1-u);
        drops[i*3+2]=Math.cos(a)*u*2.7;
      }
      sprayGeo.attributes.position.needsUpdate=true;
      hudClock+=dt;if(hudClock>=.09){hudClock=0;updateOverlay();}
      renderer.render(scene,camera);loading.hidden=true;hud.hidden=false;requestAnimationFrame(frame);
    }catch(e){running=false;fail(e);}
  }
  requestAnimationFrame(frame);
}
