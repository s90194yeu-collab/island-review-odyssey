/* 複習造島 | 在既有地形和互動物件上建立庭園、迎賓門與嘉年華細節。 */
(function () {
  "use strict";
  const TAU = 2 * Math.PI;
  const gold = "#ffc45e", brass = "#bc7340", ivory = "#fff1ce", ink = "#29375a";
  const red = "#e24a52", teal = "#117f88", jade = "#369573";
  const sides = [-1, 1];
  function random(seed) {
    return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  }

  // 在 CPU 端烘焙靜態頂點，讓一整片花園、燈座或拱門各只需要一次繪製。
  class Batch {
    constructor(scene) {
      this.scene = scene;
      this.pos = []; this.normal = []; this.uv = []; this.color = []; this.index = [];
      this.obj = new THREE.Object3D();
      this.vec = new THREE.Vector3();
      this.tint = new THREE.Color();
      this.normalMatrix = new THREE.Matrix3();
    }
    stamp(g, matrix, tint) {
      const a = g.attributes, v = this.vec, off = this.pos.length / 3;
      this.normalMatrix.getNormalMatrix(matrix);
      this.tint.set(tint);
      for (let i = 0; i < a.position.count; i++) {
        v.fromBufferAttribute(a.position, i).applyMatrix4(matrix);
        this.pos.push(v.x, v.y, v.z);
        v.fromBufferAttribute(a.normal, i).applyNormalMatrix(this.normalMatrix);
        this.normal.push(v.x, v.y, v.z);
        this.color.push(this.tint.r, this.tint.g, this.tint.b);
        this.uv.push(a.uv ? a.uv.getX(i) : 0, a.uv ? a.uv.getY(i) : 0);
      }
      if (g.index) {
        for (let i = 0; i < g.index.count; ++i) this.index.push(off + g.index.getX(i));
      } else {
        for (let i = 0; i < a.position.count; ++i) this.index.push(off + i);
      }
    }
    shape(kind, tint, x,y,z, w,h,d, rx=0,ry=0,rz=0) {
      const o = this.obj;
      o.position.set(x,y,z);
      o.scale.set(w,h,d);
      o.rotation.set(rx,ry,rz);
      o.updateMatrix();
      this.stamp(this.scene.forms[kind],o.matrix,tint);
    }
    beam(c, a, b, r, kind="pole") {
      const o = this.obj;
      o.position.set((a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2);
      const dir = this.vec.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
      o.scale.set(r,dir.length(),r);
      o.quaternion.setFromUnitVectors(o.up,dir.normalize());
      o.updateMatrix();
      this.stamp(this.scene.forms[kind],o.matrix,c);
    }
    box(...args) { this.shape("box",...args); }
    ball(c,x,y,z,w,h=w,d=w,ry=0) { this.shape("ball",c,x,y,z,w,h,d,0,ry); }
    ring(c,x,y,z,r,vertical=false) { this.shape("ring",c,x,y,z,r,r,r,vertical ? 0 : Math.PI/2); }
    mesh(parent, material=this.scene.paint, shadow=true) {
      const g = new THREE.BufferGeometry();
      for (const [key, arr, size] of [["position",this.pos,3],["normal",this.normal,3],["color",this.color,3],["uv",this.uv,2]]) {
        g.setAttribute(key, new THREE.Float32BufferAttribute(arr,size));
      }
      g.setIndex(this.index);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g,material);
      m.castShadow = m.receiveShadow = shadow;
      parent.add(m);
      return m;
    }
  }

  class IslandDetails {
    constructor(s) {
      this.s = s;
      this.forms = {
        box: new THREE.BoxGeometry(1,1,1),
        pole: new THREE.CylinderGeometry(1,1,1,7),
        branch: new THREE.CylinderGeometry(0.57,1,1,7),
        bell: new THREE.CylinderGeometry(0.76,1,1,14),
        ball: new THREE.DodecahedronGeometry(1,0),
        crown: new THREE.IcosahedronGeometry(1,1),
        tip: new THREE.ConeGeometry(1,1,8),
        gem: new THREE.OctahedronGeometry(1),
        ring: new THREE.TorusGeometry(1,0.035,5,36)
      };
      this.paint = new THREE.MeshLambertMaterial({vertexColors:true});
      this.lit = new THREE.MeshBasicMaterial({vertexColors:true});
      this.lights = [];
      this.night = 0;
      this.animations = [];
      this.petals = [];
      this.debris = [];
      this.cache = new THREE.Object3D();
    }
    batch() { return new Batch(this); }
    light(x,y,z,color=gold) { this.lights.push({x,y,z,color}); }
    // 光暈只由一個點雲繪製，不為每盞燈增加獨立光源。
    points(parent,count,material) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position",new THREE.BufferAttribute(new Float32Array(count*3),3));
      const cloud = new THREE.Points(g,new THREE.PointsMaterial({
        transparent:true, depthWrite:false, map:this.s._getSoftGlowTex(), ...material
      }));
      cloud.frustumCulled = false;
      parent.add(cloud);
      return cloud;
    }
    // 靜態橋面依材質合併。活動閘門、點擊對象及燈具顏色仍由原邏輯管理。
    joinBridge(group) {
      const groups = new Map();
      group.traverse(o => {
        if (!o.isMesh || o.material.transparent || Array.isArray(o.material)) return;
        if (!groups.has(o.material)) groups.set(o.material,[]);
        groups.get(o.material).push(o);
      });
      group.updateMatrixWorld(true);
      const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
      for (const [mat,objects] of groups) {
        if (objects.length < 2) continue;
        const b = this.batch();
        for (const obj of objects) {
          b.stamp(obj.geometry,new THREE.Matrix4().multiplyMatrices(inv,obj.matrixWorld),0xffffff);
          obj.parent.remove(obj);
        }
        b.mesh(group,mat,!mat.isMeshBasicMaterial);
      }
    }
    bridge(group, meta, island) {
      this.joinBridge(group);
      const b = this.batch();
      const point = (t,side,dy) => {
        const r = meta.startDist + (meta.endDist-meta.startDist)*t;
        return [r*meta.dxAxis-meta.dzAxis*side,
          meta.startY+(meta.endY-meta.startY)*t+Math.sin(Math.PI*t)*1.45+dy,
          r*meta.dzAxis+meta.dxAxis*side];
      };
      for (const side of sides) {
        const off = side*1.22;
        for (let i=0; i<=8; i++) {
          const p = point(i/8,off,0.78);
          this.light(...p);
          b.shape("bell",ink,p[0],p[1]+0.135,p[2],0.175,0.075,0.175);
          b.shape("pole",brass,p[0],p[1]-0.15,p[2],0.136,0.08,0.136);
          if (i===8) break;
          let prev = point(i/8,off,0.48);
          for (let j=1;j<=4;j++) {
            const now = point((i+j/4)/8,off,0.48-0.19*Math.sin(Math.PI*j/4));
            b.beam("#aa7650",prev,now,0.026);
            if(j===2) b.shape("gem",island.colors.primary,now[0],now[1]-0.08,now[2],0.11,0.14,0.11);
            prev=now;
          }
        }
        for (const t of [0.31,0.69]) {
          const p=point(t,off,0.15), top=point(t,off,2.48);
          b.beam(ink,p,top,0.053);
          b.ball(gold,...top,0.1);
          const end=point(t,side*1.88,2.38);
          b.beam(brass,point(t,off,2.38),end,0.034);
          const yaw=Math.atan2(meta.dxAxis,meta.dzAxis);
          const mid=point(t,side*1.56,1.94);
          b.box(island.colors.primary,...mid,0.54,0.86,0.042,0,yaw);
          b.box(ivory,mid[0],mid[1]-0.31,mid[2],0.55,0.055,0.05,0,yaw);
          b.shape("gem",gold,...mid,0.165,0.218,0.08,0,yaw);
        }
      }
      const mid = point(0.5,0,0);
      this.s.visuals.detail(b.mesh(group),mid[0],mid[2],1.15);
    }
    tree(b,x,y,z,h,palette,rng) {
      b.beam("#714746",[x,y-0.08,z],[x+0.05,y+h*0.68,z],h*0.065,"branch");
      for(let i=0;i<6;i++){
        const a = TAU*i/5+0.64, radial=i===5 ? 0 : h*(0.19+rng()*0.075);
        const px=x+Math.cos(a)*radial, pz=z+Math.sin(a)*radial;
        const py=y+h*(i===5 ? 0.87 : 0.58+rng()*0.14);
        b.beam("#8c5a42",[x,y+h*0.32,z],[px,py,pz],h*0.032,"branch");
        const tint=palette[i%palette.length];
        b.shape("crown",tint,px,py,pz,h*0.26,h*0.217,h*0.25,rng(),a);
        for(let k=0;k<4;k++) {
          const u=a+1.72*k;
          b.ball(palette[(i+k)%palette.length],px+Math.cos(u)*h*0.18,py+h*(rng()*0.23-0.08),pz+Math.sin(u)*h*0.18,h*0.126,h*0.096,h*0.13,u);
        }
      }
    }
    flowers(b,x,y,z,size,rng,colors) {
      for(let k=0;k<8;k++) {
        const a=rng()*TAU;
        const dx=x+Math.sin(a)*size*rng(), dz=z+Math.cos(a)*size*rng();
        b.ball(k%2?jade:"#6bb86a",dx,y+0.115,dz,0.26,0.21,0.25);
        const col=colors[k%colors.length];
        for(let j=0;j<5;j++) {
          const t=TAU*j/5;
          b.shape("gem",col,dx+0.067*Math.sin(t),y+0.301,dz+0.067*Math.cos(t),0.05,0.046,0.092,0,t);
        }
        b.ball("#ffbe39",dx,y+0.34,dz,0.047);
      }
    }
    plaza(hub, fountain, y) {
      const garden=this.batch(), trim=this.batch(), water=this.batch(), rng=random(1977);
      const pink=["#fa98ae","#ffd2cb","#ffb6b5","#ed7c9b"];
      const citrus=["#58ab73","#9bd457","#70c974","#419778"];
      for(const side of sides) {
        for(const [dx,z,h] of [[5.75,-0.8,4.5],[9.4,5.7,3.9],[7.38,-7.12,4.12]]) {
          const x=side*dx;
          this.s._addCircleCollider(x,z,0.56,y+h);
          garden.shape("bell","#f2d3a5",x,y+0.205,z,0.83,0.41,0.83);
          garden.ring(brass,x,y+0.366,z,0.72);
          this.tree(garden,x,y+0.38,z,h,dx===9.4?citrus:pink,rng);
          this.flowers(garden,x,y+0.36,z,0.56,rng,["#ff6376",ivory,"#fab95f"]);
        }
        for(let i=0;i<4;i++) {
          const z=1.6+i*1.18;
          const x=side*4.65;
          trim.box("#e3b582",x,y+0.135,z,0.76,0.27,1.2);
          trim.box(ivory,x,y+0.252,z,0.84,0.075,1.21);
          this.flowers(garden,x,y+0.27,z,0.39,rng,["#ff7085",ivory,"#b292fc"]);
        }
        this.s._addBoxCollider(side*4.65,3.36,0.4,2.34,0,y+0.57);
        this.light(side*7.2,y+2.2,5.8);
        // 屋前的銅框展示窗與紅瓦雨棚，置於花園側邊。
        const x=side*5.75;
        for(const dx of [-0.77,0.77]) trim.box("#7d4c40",x+dx,y+1.03,-3.35,0.12,2.06,0.13);
        trim.box("#794138",x,y+1.36,-3.35,1.64,1.1,0.2);
        trim.box("#ffdb91",x,y+1.36,-3.23,1.42,0.9,0.06);
        for (const dx of [-0.47,0,0.47]) trim.box(brass,x+dx,y+1.36,-3.18,0.04,0.88,0.05);
        trim.box(brass,x,y+1.36,-3.18,1.42,0.04,0.05);
        for(let j=0;j<12;j++) {
          const px=x-0.91+j*0.166;
          for(const dir of sides) trim.beam(j%2?red:"#ae3638",[px,y+2.32,-3.35],[px,y+1.98,-3.35+dir*0.54],0.104);
        }
        this.s._addBoxCollider(x,-3.35,0.84,0.19,0,y+2.4);
        this.light(x,y+1.38,-3.08);
      }
      garden.mesh(hub);
      this.s.visuals.detail(trim.mesh(hub),0,0,1.15);
      const metal=this.batch();
      metal.ring(brass,0,0.27,0,0.93);
      metal.ring(ivory,0,0.28,0,0.86);
      metal.shape("bell",teal,0,0.46,0,0.23,0.39,0.23);
      metal.ring(gold,0,0.63,0,0.25);
      for(let i=0;i<8;i++){
        const angle=TAU*i/8, sn=Math.sin(angle), cs=Math.cos(angle);
        metal.shape("gem",gold,0.92*sn,0.18,0.92*cs,0.12,0.14,0.12,0,angle);
        let p=[0,0.62,0];
        for(let j=1;j<=10;j++){
          const u=j/10;
          const q=[0.76*sn*u,0.62+1.65*u-2.01*u*u,0.76*cs*u];
          water.beam(j>7?"#e0fbff":"#63d5ed",p,q,0.02+0.012*u);
          p=q;
        }
      }
      metal.mesh(fountain);
      water.mesh(fountain,this.lit,false);
      this.light(0,y+0.65,1.2,"#6ee9ff");
      this.jet = this.points(fountain,48,{size:0.116,color:"#ecffff",opacity:0.9});
      this.s.visuals.detail(this.jet,0,1,0.8,1);
      this.animations.push(t=>{
        if (!this.jet.visible) return;
        const pos=this.jet.geometry.attributes.position;
        for(let i=0;i<48;i++) {
          const u=(i/48+t*0.82)%1,a=i*2.4;
          pos.setXYZ(i,Math.sin(a)*u*0.54,0.62+3.7*u-4.02*u*u,Math.cos(a)*u*0.54);
        }
        pos.needsUpdate=true;
      });
    }
    island(group,island,prof,height,theme) {
      const b=this.batch(), lamps=this.batch(), trees=this.batch();
      const {x:cx,z:cz}=island.position;
      const z=prof.gateZ, y=height(0,z), color=island.colors.primary;
      const rng=random(673+prof.styleCode);
      const palette=theme.foliageColors;
      for(const side of sides){
        const x=side*3.55;
        for(const h of [0.56,0.74,3.97,4.12,4.46]){
          b.shape("pole",h===3.97?color:gold,x,y+h,z,0.319,0.078,0.319);
        }
        this.light(cx+side*3.13,y+3.15,cz+z);
        this.flowers(trees,x,y,z+0.41,0.49,rng,[ivory,palette[0],palette[1]]);
        // 六座門樓皆保留中央通道與原題字，依原地貌製作不同的近景。
        if(island.id==="chinese"){
          for(let i=0;i<22;i++) {
            const px=side*(0.1+i*0.207);
            const py=y+5.53+0.38*Math.pow(Math.abs(px)/4.4,3);
            for(const dir of sides) b.beam(i%2?"#2b5059":"#356369",[px,py,z],[px,py-0.35,z+dir*0.77],0.109);
            b.ball(brass,px,py-0.34,z+0.77,0.067);
          }
          for (let i=0;i<3;i++) {
            const px=side*(1.75+i*0.59);
            const py=y+3.73+i*0.15;
            b.beam(brass,[px,y+4.74,z],[px,py-0.49,z],0.02);
            lamps.ball("#f96547",px,py,z,0.21,0.31,0.21);
            for(const d of sides) b.shape("pole",gold,px,py+d*0.27,z,0.14,0.068,0.14);
          }
        } else if(island.id==="english"){
          for(let i=0;i<9;i++) {
            const px=side*(1.43+i*0.24), py=y+4.12+0.039*i;
            b.beam("#9b4a2b",[px,y+4.77,z],[px,py,z],0.013);
            b.box(i%2?"#e34949":ivory,px,py,z,0.17,0.29,0.075,0,0,side*0.11);
            b.ball(gold,px,py-0.045,z+0.034,0.042);
          }
          b.box("#b73a37",side*2.08,y+5.35,z,4.17,0.22,0.7,0,0,side*0.075);
          b.box(ink,side*2.08,y+5.52,z,4.46,0.17,0.89,0,0,side*0.075);
        } else if(island.id==="listening"){
          for(let j=0;j<13;j++){
            const px=side*(j+0.5)*0.17, h=0.22+0.84*Math.pow(Math.cos(0.67*j),2);
            lamps.box(j%3?"#74f5fa":"#cbb4ff",px,y+5.34+h/2,z,0.075,h,0.11);
          }
          for(let k=0;k<7;k++){
            const px=x+side*0.27*Math.cos(k*1.14), pz=z+0.24*Math.sin(k*1.14);
            b.shape("gem",k%2?"#44c2e3":"#8970d3",px,y+0.8,pz,0.21,0.45+rng()*0.55,0.22,0,0,side*-0.26);
          }
        } else if(island.id==="geography"){
          for(let i=0;i<4;i++) {
            const px=side*(1.4+i*0.71), h=i===1?1.52:0.95-rng()*0.47;
            b.shape("tip","#47736d",px,y+5.1+h/2,z,0.77,h,0.48);
            b.shape("tip",ivory,px,y+5.1+h*0.85,z,0.244,h*0.32,0.16);
          }
          for(let i=0;i<9;i++) b.box(i%3?ivory:gold,x,y+1.0+i*0.26,z+0.263,i%3?0.175:0.34,0.035,0.09);
        } else {
          const civic=island.id==="civics";
          const fabric=civic?"#097970":"#415497";
          for(let j=0;j<8;j++) {
            const ang=j*TAU/8;
            b.shape("pole",ivory,x+0.24*Math.cos(ang),y+2.33,z+0.24*Math.sin(ang),0.035,3.17,0.035);
          }
          b.box(fabric,side*2.27,y+3.88,z,0.84,1.55,0.09);
          b.shape("gem",fabric,side*2.27,y+3.1,z,0.6,0.45,0.06);
          b.ring(gold,side*2.27,y+3.98,z+0.063,0.287,true);
          if(civic){
            b.box(ivory,side*2.27,y+3.98,z+0.08,0.037,0.37,0.05);
            b.box(gold,side*2.27,y+4.08,z+0.08,0.36,0.036,0.046);
            for(const q of sides) b.shape("bell",gold,side*2.27+q*0.14,y+3.93,z+0.08,0.077,0.062,0.055,Math.PI);
          }else{
            for(let j=0;j<6;j++){
              const a=j*TAU/6;
              b.shape("gem",ivory,side*2.27+0.11*Math.sin(a),y+3.98+0.11*Math.cos(a),z+0.085,0.065,0.113,0.048,0,0,-a);
            }
          }
        }
      }
      // 沿著既有樹位擴展樹冠，不在步道另放障礙物。
      for(const entry of this.s.islandTreeSlots) {
        const tree=entry.slot.parent;
        if(!tree || tree.parent!==group || entry.isPine) continue;
        const {x,y:ty,z:tz}=tree.position, h=tree.scale.x;
        for(let i=0;i<4;i++) {
          const a=TAU*i/4+rng();
          const q=[x+Math.cos(a)*0.92*h, ty+(1.74+rng()*0.61)*h, tz+Math.sin(a)*0.92*h];
          trees.beam("#885334",[x,ty+h*0.67,tz],q,0.09*h,"branch");
          trees.shape(island.id==="listening"?"gem":"crown",palette[i%palette.length],...q,0.65*h,0.63*h,0.68*h,0,a);
        }
      }
      const cottage=this.s.islandCottageSlots.find(c=>c.island.id===island.id);
      if(cottage) {
        this.light(cx+cottage.house.position.x+0.57,cottage.house.position.y+1.1,cz+cottage.house.position.z+0.76);
      }
      this.s.visuals.detail(b.mesh(group),cx,cz,1.32);
      if(lamps.index.length) this.s.visuals.detail(lamps.mesh(group,this.lit,false),cx,cz);
      this.s.visuals.detail(trees.mesh(group),cx,cz);
    }
    mist(parent,origin) {
      const cloud=this.points(parent,19,{size:0.61,opacity:0.23,color:"#deffff"});
      this.s.visuals.detail(cloud,origin.x+parent.position.x,origin.z+parent.position.z,0.78,1);
      this.animations.push(t=>{
        if (!cloud.visible) return;
        const pos=cloud.geometry.attributes.position;
        for(let i=0;i<pos.count;i++) {
          const u=(i/19+t*0.63)%1;
          pos.setXYZ(i,0.17+Math.sin(i*5.4+u)*0.69,0.1+Math.sin(u*Math.PI)*0.58,0.31+0.65*u);
        }
        pos.needsUpdate=true;
      });
    }
    festival(group,y,refs){
      const {tentGroup,tentRoof,slotBooth,prizeBooth,wheelStand,cardTable} = refs;
      const b=this.batch(), bulbs=this.batch(), t=this.batch();
      // 用旋轉曲面雕出八瓣篷頂。保留原 mesh 身分和射線點擊目標。
      const section=[];
      for(let i=0;i<=18;i++){
        const v=i/18;
        section.push(new THREE.Vector2(2.69*Math.pow(1-v,1.63)+0.052*v,-1.025+2.05*v));
      }
      const roof=new THREE.LatheGeometry(section,96);
      const pos=roof.attributes.position;
      for(let i=0;i<pos.count;i++){
        const angle=Math.atan2(pos.getX(i),pos.getZ(i)), fold=1+0.025*Math.sin(16*angle);
        pos.setXYZ(i,pos.getX(i)*fold,pos.getY(i),pos.getZ(i)*fold);
      }
      roof.computeVertexNormals();
      tentRoof.geometry.dispose();
      tentRoof.geometry=roof;
      tentRoof.material.side=THREE.DoubleSide;
      for(let i=0;i<32;i++) {
        const a=i*TAU/32, x=Math.sin(a), z=Math.cos(a);
        t.ball(i%2?red:ivory,2.35*x,2.06,2.35*z,0.33,0.235,0.32,a);
        bulbs.ball(i%2?gold:ivory,50+2.61*x,y+2.09,6.8+2.61*z,0.072);
        if(i%4===0) this.light(50+2.62*x,y+2.08,6.8+2.62*z);
        if(i%2===0){
          let last=[x*2.69,2.195,z*2.69];
          for(let j=3;j<section.length;j+=3) {
            const r=section[j].x+0.016;
            const p=[x*r,section[j].y+3.22,z*r];
            t.beam(gold,last,p,0.025);
            last=p;
          }
        }
      }
      t.ring(gold,0,0.12,0,2.335);
      t.shape("pole",brass,0,4.82,0,0.043,1.08,0.043);
      t.ball(gold,0,5.4,0,0.102);
      const cloth=new THREE.PlaneGeometry(1.14,0.53,12,3);
      const cp=cloth.attributes.position;
      for(let i=0;i<cp.count;i++) cp.setY(i,cp.getY(i)*(0.57-cp.getX(i))/1.14);
      const flag=new THREE.Mesh(cloth,new THREE.MeshLambertMaterial({color:red,side:THREE.DoubleSide}));
      flag.position.set(0.57,5.01,0);
      tentGroup.add(flag);
      this.animations.push(time=>{
        if (!this.fairVisible || this.s.visuals.config.rank===0) return;
        for(let i=0;i<cp.count;i++){
          const x=cp.getX(i)+0.57;
          cp.setZ(i,0.14*x*Math.sin(time*3.7-x*5.1));
        }
        cp.needsUpdate=true;
        cloth.computeVertexNormals();
      });
      this._arcadeTentExtras = t.mesh(tentGroup);
      this.interactive(this._arcadeTentExtras,"race");
      for (const side of sides) {
        // 拉霸亭的立體貓耳、拉桿和機械滾筒。兩側保留中文標示。
        const x=44.2+side*0.65;
        b.shape("tip","#622f83",x,y+2.73,6.4,0.35,0.79,0.35,0,0,-side*0.24);
        b.shape("tip","#ff95ae",x,y+2.73,6.4+0.102,0.252,0.53,0.253,0,0,-side*0.24);
        for(const dx of [44.2,55.8]){
          b.box(brass,dx,y+0.09,6.4,2.01,0.18,1.58);
          b.box(gold,dx,y+0.86,6.4,2.03,0.1,1.82);
          b.box("#633341",dx+side*0.86,y+1.04,6.4,0.13,1.72,1.49);
          for(let j=0;j<6;j++){
            for(const dir of sides) bulbs.ball(j%2?ivory:gold,dx+side*0.85,y+0.95+j*0.175,6.4+dir*0.771,0.044);
          }
        }
        const dz=6.4+side*0.764;
        for(let i=0;i<3;i++) {
          const px=44.2+(i-1)*0.44;
          b.shape("pole",ivory,px,y+0.503,dz,0.252,0.389,0.252,0,0,Math.PI/2);
          b.shape("gem",[red,teal,red][i],px,y+0.51,dz+side*0.251,0.115,0.146,0.048);
        }
        b.box("#72393a",55.8,y+0.487,dz,1.62,0.59,0.11);
        for(let j=0;j<4;j++) {
          const px=55.8+(j-1.5)*0.365;
          const pz=dz+side*0.126;
          b.box([jade,red,"#9583ef","#ef8642"][j],px,y+0.463,pz,0.318,0.33,0.23);
          b.box(gold,px,y+0.464,pz,0.055,0.343,0.255);
          b.box(ivory,px,y+0.537,pz,0.322,0.05,0.253);
          for(const q of sides) b.ball(gold,px+q*0.06,y+0.666,pz,0.075,0.041,0.041);
        }
        b.ring(gold,41.2,y+1.48,5.2+side*0.085,0.954,true);
        for(let i=0;i<26;i++){
          const a=i*TAU/26;
          bulbs.ball(i%2?ivory:"#ffa25f",41.2+0.951*Math.sin(a),y+1.48+0.951*Math.cos(a),5.2+side*0.116,0.045);
        }
        b.shape("bell",brass,58.6+side*1.42,y+0.082,5.2,0.235,0.15,0.235);
        b.ring(gold,58.6+side*1.42,y+0.53,5.2,0.286);
      }
      b.beam(brass,[45.13,y+0.64,6.4],[45.42,y+1.55,6.4],0.062);
      b.ball(red,45.42,y+1.55,6.4,0.16);
      b.shape("bell",gold,58.6,y+0.15,5.2,0.42,0.24,0.42);
      b.ring(gold,58.6,y+0.962,5.2,1.085);
      b.ring("#e6cc90",58.6,y+0.975,5.2,0.86);
      b.shape("gem",red,58.34,y+0.998,5.32,0.049,0.008,0.066);
      b.shape("gem",ink,58.84,y+0.998,5.36,0.049,0.008,0.066);
      for(const booth of [slotBooth,prizeBooth,cardTable,wheelStand]){
        this.light(booth.position.x,y+1.92,booth.position.z+0.86);
      }
      const bMesh = b.mesh(group);
      const bulbsMesh = bulbs.mesh(group,this.lit,false);
      this._arcadeBoothExtras = [bMesh, bulbsMesh];
      this.s.visuals.detail(bMesh,50,0,1.4);
      this.s.visuals.detail(bulbsMesh,50,0,1.35);
      this.track(group,y);
    }
    interactive(mesh,tab) {
      mesh.userData = {isArcade:true,arcadeTab:tab};
      this.s.clickTargets.push(mesh);
    }
    track(group,y) {
      const grandstand=this.batch(), lights=this.batch(), flags=this.batch();
      const colors=[red,teal,gold,"#f999b7","#8d8fe5",ivory];
      const rng=random(721);
      const bulbs=[];
      // 看台在北緣，避開跑道、入口和起跑柵欄。
      for(let row=0;row<3;row++){
        const z=-5.46-0.77*row;
        const h=0.42+row*0.42;
        grandstand.box(ink,50,y+h*0.5,z,15.1,h,0.8);
        grandstand.box(row%2?teal:"#a8474c",50,y+h-0.085,z+0.37,15.13,0.145,0.084);
        for(let k=0;k<22;k++){
          if(k===10||k===11||rng()<0.17) continue;
          const x=43.22+k*0.65;
          const fur=["#ffcd8b","#fff3d9","#9ba3c1","#534a60"][Math.floor(4*rng())];
          const col=colors[(row*3+k)%colors.length];
          grandstand.ball(col,x,y+h+0.18,z,0.226,0.245,0.185);
          grandstand.ball(fur,x,y+h+0.459,z,0.228,0.191,0.185);
          for (const side of sides) {
            grandstand.shape("tip",fur,x+side*0.137,y+h+0.626,z,0.093,0.179,0.085,0,0,-0.29*side);
            grandstand.ball("#241d34",x+0.084*side,y+h+0.469,z+0.16,0.03,0.045,0.03);
          }
        }
      }
      this.s._addBoxCollider(50,-6.23,7.54,1.17,0,y+2);
      for(const x of [42.46,46.23,50,53.77,57.54]) {
        grandstand.beam(brass,[x,y,-7.44],[x,y+3.52,-7.44],0.071);
        grandstand.ball(gold,x,y+3.54,-7.44,0.12);
      }
      for(let i=0;i<40;i++){
        const x=42.46+0.377*i;
        const level=k=>3.44-0.45*Math.sin(Math.PI*(k%10)/10);
        flags.beam(ink,[x,y+level(i),-7.44],[x+0.377,y+level(i+1),-7.44],0.019);
        flags.shape("tip",colors[i%6],x+0.188,y+level(i+0.5)-0.252,-7.44,0.174,0.506,0.046,Math.PI);
        bulbs.push([x,y+0.25,-5.01]);
      }
      for(const z of [-4.4,2]){
        grandstand.shape("bell",red,59.5,y+0.38,z,0.31,0.76,0.31);
        grandstand.shape("tip",red,59.5,y+3.92,z,0.46,0.97,0.46);
        grandstand.ball(gold,59.5,y+4.47,z,0.15);
        for(let j=0;j<6;j++) grandstand.ring(ivory,59.5,y+0.89+0.29*j,z,0.197);
      }
      for(let i=0;i<20;i++) {
        const z=-4.36+i*0.331;
        lights.ball(gold,59.31,y+3.51,z,0.078);
        if (i%4===0) this.light(59.31,y+3.51,z);
      }
      grandstand.box(ink,40.2,y+1.7,-4.36,0.42,1.35,0.27);
      const signals=[];
      for(let i=0;i<3;i++){
        const lamp=new THREE.Mesh(this.forms.ball,new THREE.MeshBasicMaterial({color:ink}));
        lamp.scale.setScalar(0.144);
        lamp.position.set(40.2,y+2.13-i*0.43,-4.19);
        group.add(lamp);
        signals.push(lamp);
      }
      const chase=this.points(group,bulbs.length,{size:0.246,color:"#ffda73",blending:THREE.AdditiveBlending});
      this.s.visuals.detail(chase,50,0,0.88,1);
      this.animations.push(t=>{
        const race=this.s.arcadeRace;
        const step=!race ? 0 : race.phase==="countdown" ? Math.min(1,Math.floor((race.timer/race.countdownSec)*2)) : 2;
        signals.forEach((m,i)=>m.material.color.set(step===i?[red,gold,"#86ff76"][i]:"#3d4160"));
        if(!chase.visible) return;
        const pos=chase.geometry.attributes.position;
        for(let i=0;i<bulbs.length;i++) {
          const p=bulbs[i];
          pos.setXYZ(i,p[0],p[1],p[2]-((i+Math.floor(t*7))%6<2?0:0.2));
        }
        pos.needsUpdate=true;
      });
      this.interactive(grandstand.mesh(group),"race");
      flags.mesh(group);
      this.s.visuals.detail(lights.mesh(group,this.lit,false),50,0);
    }
    finish(){
      const s=this.s;
      this.glow=this.points(s.scene,this.lights.length,{
        size:1.22,blending:THREE.AdditiveBlending,vertexColors:true,opacity:0.56
      });
      const pos=this.glow.geometry.attributes.position, colors=[];
      this.lights.forEach(({x,y,z,color},i)=>{
        pos.setXYZ(i,x,y,z);
        const c=new THREE.Color(color);
        colors.push(c.r,c.g,c.b);
      });
      this.glow.geometry.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
      const rng=random(821);
      this.fall=new THREE.InstancedMesh(this.forms.gem,
        new THREE.MeshBasicMaterial({color:0xffffff}),86);
      this.fall.frustumCulled=false;
      for(let i=0;i<this.fall.count;++i){
        this.petals.push([rng()*22-11,rng()*6,rng()*19-9.5,rng()*TAU]);
        this.fall.setColorAt(i,new THREE.Color(i%3===0?ivory:"#ffafc7"));
      }
      s.scene.add(this.fall);
      this.dustCloud=this.points(s.scene,36,{size:0.235,opacity:0.66,color:"#ffe5af"});
      this.dustCloud.geometry.setDrawRange(0,0);
      // 靜態光暈貼在街燈附近，不新增逐像素燈光。
      this.spill=new THREE.MeshBasicMaterial({map:s._getSoftGlowTex(),transparent:true,
        depthWrite:false,blending:THREE.AdditiveBlending,color:"#ffaf52"});
      const pool=new THREE.PlaneGeometry(4.5,4.5);
      for(const [x,y,z] of [[-7.2,4.4,5.8],[7.2,4.4,5.8],[44.2,2.6,6.4],[55.8,2.6,6.4],[50,2.6,4.25]]){
        const m=new THREE.Mesh(pool,this.spill);
        m.rotation.x=-Math.PI/2;
        m.position.set(x,y+0.034,z);
        s.scene.add(m);
      }
      this.atmosphere(s.atmosphereMode);
    }
    atmosphere(mode){
      this.night=mode==="night"?1:mode==="sunset"?0.54:0;
      this.glow.material.opacity=this.night*0.72;
      this.spill.opacity=this.night*0.35;
      this.fall.material.color.set(mode==="night"?"#778ccc":mode==="sunset"?"#ffd3a9":"#ffffff");
    }
    dust(ps){
      if (!ps.onGround || this.s.visuals.config.rank===0) return;
      for(let i=0;i<4 && this.debris.length<36;i++) {
        this.debris.push({x:ps.x-0.16*ps.faceX,z:ps.z-0.16*ps.faceZ,
          y:ps.groundY+0.07, vx:Math.random()*1.45-0.725,vz:Math.random()*1.45-0.725,age:0});
      }
    }
    update(t,dt){
      const s=this.s, rank=s.visuals.config.rank;
      this.fairVisible = (s.camera.position.x-50)**2 + s.camera.position.z**2 < 75**2;
      this.glow.visible=this.night>0;
      if (this.glow.visible) this.glow.material.size=(rank?1.28:0.88)+Math.sin(t*1.5)*0.044;
      for(const animation of this.animations) animation(t);
      const ps=s.pantherState, island=s.nearIslandId;
      this.fall.visible=rank>0 && s.cameraMode==="follow" && !ps.onWater &&
        (Math.hypot(ps.x,ps.z)<16 || island==="english" || island==="chinese" || island==="history");
      if(this.fall.visible) {
        const o=this.cache;
        this.fall.count=rank===2?86:44;
        const base=s.islandGroups.get(island);
        const ox=base ? base.position.x : 0;
        const oz=base ? base.position.z+6 : 0;
        for(let i=0;i<this.fall.count;i++){
          const [x,h,z,a]=this.petals[i];
          const wx=ox+x+Math.sin(t*0.7+a)*1.05, wz=oz+z+Math.cos(t*0.8+a)*0.85;
          const u=(h+0.64*t)%6;
          const size=Math.min(1,u*1.6,(6-u)*2.1)*0.054;
          o.position.set(wx,ps.groundY+6-u,wz);
          o.rotation.set(t*1.5+a,t+a,Math.sin(t*2.7+a));
          o.scale.set(size*0.59,size*0.14,size);
          o.updateMatrix(); this.fall.setMatrixAt(i,o.matrix);
        }
        this.fall.instanceMatrix.needsUpdate=true;
      }
      const p=this.dustCloud.geometry.attributes.position;
      let k=0;
      for(const d of this.debris){
        d.age+=dt;
        if(d.age>=0.41) continue;
        this.debris[k]=d;
        p.setXYZ(k++,d.x+d.vx*d.age,d.y+0.23*Math.sin(d.age*8),d.z+d.vz*d.age);
      }
      this.debris.length=k;
      this.dustCloud.geometry.setDrawRange(0,k);
      this.dustCloud.visible=k>0;
      if(k) p.needsUpdate=true;
    }
  }
  window.IslandDetails=IslandDetails;
})();
