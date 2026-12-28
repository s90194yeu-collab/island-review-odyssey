/* 複習造島 | 天光、海岸與即時畫質。沿用 r128 的全域 THREE，不另載入套件。 */
(function () {
  "use strict";
  const levels = {
    light:    { rank: 0, ratio: 1.12, pixels: 1450000, shadow: 0,    detail: 40,  grass: 0.45 },
    standard: { rank: 1, ratio: 1.55, pixels: 2750000, shadow: 1024, detail: 68,  grass: 0.78 },
    ultra:    { rank: 2, ratio: 2,    pixels: 5200000, shadow: 2048, detail: 108, grass: 1 }
  };

  function recommended() {
    const compact = window.matchMedia && matchMedia("(pointer: coarse)").matches;
    if (compact || (navigator.deviceMemory && navigator.deviceMemory < 4) ||
        (navigator.hardwareConcurrency && navigator.hardwareConcurrency < 5)) return "light";
    return navigator.hardwareConcurrency >= 8 ? "ultra" : "standard";
  }

  // 每座島從實際網格取得海平面交點。把潮間帶一次畫入遮罩，免去逐像素計算八座島的距離。
  function coastAtlas(T) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1024;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 1024, 1024);
    ctx.translate(512, 512);
    ctx.scale(4, 4);
    ctx.lineJoin = "round";
    const tex = new T.CanvasTexture(canvas);
    tex.flipY = false;
    return {
      texture: tex,
      trace(mesh, x, z, segments) {
        const p = mesh.geometry.attributes.position;
        ctx.beginPath();
        for (let i = 0; i < segments; ++i) {
          let k = p.count - (segments + 1) + i;
          const stride = segments + 1;
          while (k > stride && p.getY(k - stride) < -0.35) k -= stride;
          const a = Math.max(0, k - stride);
          const f = Math.min(1, Math.max(0, (p.getY(a) + 0.35) / Math.max(0.0001, p.getY(a) - p.getY(k))));
          const px = x + p.getX(a) + (p.getX(k) - p.getX(a)) * f;
          const pz = z + p.getZ(a) + (p.getZ(k) - p.getZ(a)) * f;
          if (i) ctx.lineTo(px, pz); else ctx.moveTo(px, pz);
        }
        ctx.closePath();
        ctx.globalCompositeOperation = "lighten";
        for (let i = 32; i > 0; --i) {
          ctx.lineWidth = i * 0.55;
          const c = 255 - i * 7.95;
          ctx.strokeStyle = 'rgb(' + c + ',' + c + ',' + c + ')';
          ctx.stroke();
        }
        ctx.fillStyle = "#fff";
        ctx.fill();
        tex.needsUpdate = true;
      }
    };
  }

  // 可重覆取樣的兩組雜訊和波紋斜率，天空和海洋共用同一張紋理。
  function noiseMap(T) {
    const n = 256, a = new Uint8Array(n * n * 4);
    let seed = 48901;
    for (let y = 0; y < n; ++y) for (let x = 0; x < n; ++x) {
      const i = 4 * (y * n + x);
      const u = Math.PI * 2 * x / n, v = Math.PI * 2 * y / n;
      seed = (1664525 * seed + 1013904223) >>> 0;
      a[i] = seed >>> 24;
      a[i+1] = 128 + 56*Math.cos(6*u + 2*v + Math.sin(5*v)) + 32*Math.sin(13*u - 9*v) + 28*Math.cos(21*v + 7*u);
      a[i+2] = 128 + 54*Math.sin(10*v + u + Math.cos(4*u)) + 34*Math.cos(7*v - 11*u) + 24*Math.sin(17*u + 11*v);
      a[i+3] = 255;
    }
    const tex = new T.DataTexture(a, n, n, T.RGBAFormat);
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.minFilter = T.LinearMipMapLinearFilter;
    tex.magFilter = T.LinearFilter;
    tex.generateMipmaps = tex.needsUpdate = true;
    return tex;
  }

  class WorldVisuals {
    constructor(scene, level) {
      const T = window.THREE;
      this.s = scene;
      this.coast = coastAtlas(T);
      this.noise = { value: noiseMap(T) };
      this.quality = { value: 1 };
      this.fog = { value: 0.004 };
      this.shadowDir = new T.Vector3();
      this.lods = [];
      this.grass = [];
      this.lastShadowX = Infinity;
      scene.scene.add(scene.sunLight.target);
      this.apply(level);
    }

    apply(level) {
      const s = this.s;
      if (!Object.prototype.hasOwnProperty.call(levels, level)) level = recommended();
      this.level = level;
      this.config = levels[level];
      this.quality.value = this.config.rank;
      const sh = s.sunLight.shadow;
      const res = Math.min(this.config.shadow, s.renderer.capabilities.maxTextureSize);
      s.sunLight.castShadow = s.renderer.shadowMap.enabled = res > 0;
      if (res && sh.mapSize.x !== res) {
        if (sh.map) { sh.map.dispose(); sh.map = null; }
        sh.mapSize.set(res, res);
      }
      sh.bias = -0.00028;
      sh.normalBias = 0.042;
      sh.camera.near = 0.5;
      sh.camera.far = 185;
      this.lastShadowX = Infinity;
      this.resize();
      this.grass.forEach(({mesh, max}) => {
        mesh.count = Math.ceil(this.config.grass * max);
      });
    }

    resize() {
      const s = this.s;
      const {width, height} = s._getViewportSize();
      const dpr = Math.min(window.devicePixelRatio || 1, this.config.ratio,
        Math.sqrt(this.config.pixels / (width * height)));
      if (Math.abs(s.renderer.getPixelRatio() - dpr) > 0.005) s.renderer.setPixelRatio(dpr);
    }

    // 控制附加細節的可見距離，保留島體、可互動模型及物理碰撞。
    detail(mesh, x, z, range = 1, rank = 0) {
      this.lods.push({mesh, x, z, range, rank});
    }

    meadow(mesh, group) {
      const max = mesh.count;
      this.grass.push({mesh, max});
      mesh.count = Math.ceil(max * this.config.grass);
      this.detail(mesh, group.position.x, group.position.z, 1.22);
    }

    atmosphere(p, mode) {
      const s = this.s;
      const night = mode === "night", dusk = mode === "sunset";
      this.shadowDir.set(...p.skySunDir);
      // 保留低空落日的方向，抬高投影燈以避免掠射的陰影條紋。
      this.shadowDir.y = night ? 0.85 : dusk ? 0.54 : 1.15;
      this.shadowDir.normalize();
      this.lastShadowX = Infinity;
      this.density = night ? 0.0075 : dusk ? 0.0068 : 0.0056;
      this.fog.value = this.density;
      s.scene.fog.density = this.density;
      s.rimLight.color.set(night ? "#9aaeff" : dusk ? "#ffc597" : "#c1e5ff");
      s.rimLight.position.set(-20, 17, 38);
      s.terrainUniformList.forEach(u => u.uSunDir.value.copy(this.shadowDir));

    }

    frame() {
      const s = this.s, cam = s.camera.position;
      const center = s.controls ? s.controls.target : s.panther.group.position;
      const span = cam.distanceTo(center);
      const overview = span > 85;
      this.fog.value = s.scene.fog.density = (this.density || 0.0056) / Math.max(1, span / 38);
      if (s.skyMesh) s.skyMesh.position.copy(cam);
      for (const d of this.lods) {
        const range = this.config.detail * d.range;
        d.mesh.visible = !d.mesh.userData._replacedByGLB &&
          this.quality.value >= d.rank &&
          (cam.x-d.x)**2 + (cam.z-d.z)**2 + cam.y**2 < range**2;
      }
      // 定方向、分段移動的正交陰影鏡頭，讓像素集中在角色周圍。
      const width = overview ? 118 : span > 28 ? 46 : this.quality.value > 1 ? 29 : 22;
      const x = Math.round(center.x / 5) * 5, z = Math.round(center.z / 5) * 5;
      if (x !== this.lastShadowX || z !== this.lastShadowZ || width !== this.lastWidth) {
        const light = s.sunLight;
        const lens = light.shadow.camera;
        lens.left = lens.bottom = -width;
        lens.top = lens.right = width;
        lens.updateProjectionMatrix();
        light.target.position.set(x, 3, z);
        light.position.copy(light.target.position).addScaledVector(this.shadowDir, 86);
        this.lastShadowX = x; this.lastShadowZ = z; this.lastWidth = width;
      }
    }
  }

  WorldVisuals.sky = `
    varying vec3 vDir;
    uniform sampler2D uNoise;
    uniform float uTime, uNightMix, uQuality;
    uniform vec3 uHorizonColor, uMidColor, uTopColor, uSunDir, uSunColor, uFogColor, uCloudColor, uCloudShade;
    float cloud(vec2 p) {
      float a = texture2D(uNoise,p).r * 0.52 + texture2D(uNoise,p*2.09).r * 0.27;
      a += texture2D(uNoise,p*4.13).r * 0.14;
      return a + (uQuality > 0.5 ? texture2D(uNoise,p*8.15).r * 0.07 : 0.035);
    }
    void main(){
      vec3 d = normalize(vDir);
      float h = max(d.y,0.0);
      vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0,0.34,h));
      col = mix(col, uTopColor, smoothstep(0.22,0.85,h));
      col = mix(col, uFogColor, smoothstep(0.0,0.25,-d.y));
      float sun = max(0.0,dot(d,uSunDir));
      float aureole = pow(sun,12.0)*0.22 + pow(sun,145.0)*0.42;
      col += uSunColor * aureole * (1.0 - uNightMix*0.58);
      float disc = smoothstep(0.99892,0.99922,sun);
      col = mix(col, mix(vec3(1.0),uSunColor,0.47),disc);
      if (h > 0.015) {
        vec2 uv = d.xz / (h + 0.13) * 0.016 + vec2(uTime*0.00028, uTime*0.00008);
        float n = cloud(uv);
        float mask = smoothstep(0.46,0.64,n) * smoothstep(0.018,0.155,h);
        float edge = n - cloud(uv + vec2(0.0007,-0.0013));
        vec3 light = mix(uCloudShade,uCloudColor,clamp(0.28 + edge*3.2 + h*0.67,0.0,1.0));
        light += uSunColor*(1.0-smoothstep(0.49,0.64,n))*pow(sun,6.0)*0.55;
        col = mix(col, light, mask*(0.95-0.53*uNightMix));
        if (uQuality>0.5) {
          float veil = cloud(uv*vec2(0.7,3.1)-vec2(uTime*0.0006,0.15));
          col = mix(col,uCloudColor,smoothstep(0.52,0.85,veil)*0.24*(1.0-uNightMix)*smoothstep(0.07,0.45,h));
        }
      }
      gl_FragColor = vec4(col,1.0);
    }`;

  WorldVisuals.oceanVertex = `
    uniform float uTime;
    varying vec3 vWorldPos;
    void main() {
      vec4 p = modelMatrix * vec4(position,1.0);
      p.y += 0.095*sin(p.x*0.34 + p.z*0.18 + uTime*1.25)
           + 0.062*cos(p.z*0.56-p.x*0.13-uTime*1.5);
      vWorldPos=p.xyz;
      gl_Position=projectionMatrix*viewMatrix*p;
    }`;

  WorldVisuals.oceanFragment = `
    uniform float uTime, uQuality, uNightMix, uFogDensity;
    uniform vec3 uShallowColor, uDeepColor, uLagoonColor, uFoamColor, uFogColor;
    uniform vec3 uSunDir, uSunColor, uHorizonColor, uTopColor, uCloudColor;
    uniform vec2 uReefCenter;
    uniform sampler2D uNoise, uCoast;
    varying vec3 vWorldPos;
    void main() {
      vec2 p = vWorldPos.xz;
      vec3 eye = cameraPosition - vWorldPos;
      float dist = length(eye);
      eye = normalize(eye);
      float t = uTime;
      float nearView = 1.0 - smoothstep(34.0,124.0,dist);
      vec2 a = texture2D(uNoise,p*0.024+vec2(t*0.005,t*0.002)).gb-0.5;
      vec2 b = texture2D(uNoise,p.yx*0.049-vec2(t*0.003,t*0.009)).bg-0.5;
      vec2 slope = a*0.43+b*0.26;
      if(uQuality>0.5) slope += (texture2D(uNoise,p*0.11+vec2(0.005*t,-0.012*t)).gb-0.5)*0.14*nearView;
      vec3 N = normalize(vec3(slope.x,1.0,slope.y));
      vec3 R = reflect(-eye,N);
      float fresnel = 0.07 + 0.76*pow(1.0-clamp(dot(eye,N),0.0,1.0),3.8);
      float coast = texture2D(uCoast,0.5+(p+slope*0.9)/256.0).r;
      float depth = clamp((1.0-coast)*8.8,0.0,8.8);
      float shoal = 1.0 - smoothstep(0.1,8.6,depth);
      float reef = 1.0-smoothstep(23.0,38.0,length(p-uReefCenter));
      vec3 sea = mix(uDeepColor,uShallowColor,0.13+0.8*shoal+0.11*a.y);
      sea = mix(sea,uLagoonColor,clamp(0.42*reef + 0.37*shoal,0.0,0.9));
      if(uQuality>0.5 && coast>0.01){
        vec2 ca = texture2D(uNoise,p*0.06+0.018*slope+t*0.004).gb;
        float light = pow(max(0.0,1.0-abs(ca.x+ca.y-1.0)*3.2),3.0);
        sea += (vec3(0.14,0.22,0.18)*light+vec3(0.08,0.063,0.032))*shoal*(1.0-0.85*uNightMix);
      }
      vec3 sky = mix(uHorizonColor,uTopColor,smoothstep(-0.1,0.96,R.y));
      if(uQuality>1.5){
        vec2 c = R.xz*0.016/(max(R.y,0.0)+0.13) + vec2(t*0.00028,t*0.00008);
        float cloud = texture2D(uNoise,c).r*0.65+texture2D(uNoise,c*2.09).r*0.35;
        sky=mix(sky,uCloudColor,smoothstep(0.52,0.77,cloud)*0.65);
      }
      sea = mix(sea,sky,fresnel*0.72);
      float spec = clamp(dot(R,uSunDir),0.0,1.0);
      sea += uSunColor*(0.27*pow(spec,24.0)+1.32*pow(spec,360.0));
      float small = smoothstep(0.35,0.48,a.y+0.5*b.x)*nearView;
      float wave = sin(depth*4.9+1.95*t+4.0*a.x+3.0*b.y);
      float foam = (1.0-smoothstep(0.05,0.68,depth)) + smoothstep(0.52,0.96,wave)*(1.0-smoothstep(0.42,2.8,depth));
      sea = mix(sea,uFoamColor,clamp(foam*(0.76+b.x*0.5)+small*0.38,0.0,0.94));
      float fog = 1.0-exp(-uFogDensity*uFogDensity*dist*dist);
      sea = mix(sea,uFogColor,max(fog,smoothstep(175.0,365.0,length(p))));
      gl_FragColor = vec4(sea,1.0 - 0.28 * shoal * nearView * (1.0-clamp(foam,0.0,1.0)));
    }`;

  // 將黑豹毛色、制服和地標暗面拉回可辨識的色階，保留明暗轉折。
  WorldVisuals.shadeModel = function (shader) {
    if (this.map && this.map.encoding === window.THREE.sRGBEncoding) {
      shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", `
        #include <map_fragment>
        diffuseColor.rgb = pow(max(diffuseColor.rgb,vec3(0.0)),vec3(0.58));
      `);
    }
    const isHero = this.userData.hero;
    shader.fragmentShader = shader.fragmentShader.replace("#include <dithering_fragment>", `
      float edgeLight = pow(1.0-clamp(abs(dot(normalize(normal),normalize(vViewPosition))),0.0,1.0), 3.0);
      gl_FragColor.rgb += vec3(0.47,0.73,1.0)*edgeLight*${isHero ? "0.46" : "0.09"};
      #include <dithering_fragment>
    `);
  };

  WorldVisuals.recommended = recommended;
  window.IslandVisuals = WorldVisuals;
})();
