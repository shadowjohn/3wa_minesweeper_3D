'use strict';
(() => {
    const host = document.getElementById('frame');
    const info = document.getElementById('message');
    const switcher = document.getElementById('angle');
    let scene, camera, gpu, model, decoder, loading, clockTime = 0, lastTime = 0;
    let active = false, reduced = false, raf = 0, angle = 0, yaw = 0, pitch = 0;
    let width = 0, height = 0, status = 'idle';
    const mobile = window.innerWidth < 700 || matchMedia('(pointer:coarse)').matches;
    let bus, sedan, walkers = [];
    const frames = [
        {eye:[-35,3.1,10.2],target:[3,3.7,-2.3],fov:54},
        {eye:[73,2.25,10.8],target:[36,3.25,-.8],fov:56},
        {eye:[-42,23,31],target:[-1,1,-2.4],fov:50}
    ];

    function sign(text, w, h, color, background, position, parent, rotation = 0) {
        const c = document.createElement('canvas');
        c.width = 512; c.height = Math.round(512*h/w);
        const ctx = c.getContext('2d');
        ctx.fillStyle = background; ctx.fillRect(0,0,c.width,c.height);
        ctx.font = '650 '+Math.round(c.height*.72)+'px "Microsoft JhengHei",sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = color;
        ctx.fillText(text, c.width/2, c.height*.53, c.width*.91);
        const texture = new THREE.CanvasTexture(c); texture.colorSpace = THREE.SRGBColorSpace;
        const panel = new THREE.Mesh(new THREE.PlaneGeometry(w,h),
            new THREE.MeshBasicMaterial({map:texture,side:THREE.DoubleSide}));
        panel.position.fromArray(position); panel.rotation.y=rotation; parent.add(panel);
    }

    function lighting() {
        scene.fog = new THREE.FogExp2(0xc4d2c9,.0042);
        const sky = new THREE.Mesh(new THREE.SphereGeometry(820,32,18),new THREE.ShaderMaterial({
            side:THREE.BackSide,depthWrite:false,
            vertexShader:'varying vec3 dir;void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
            fragmentShader:`varying vec3 dir;void main(){vec3 d=normalize(dir);
                float h=clamp(d.y,0.,1.);vec3 c=mix(vec3(.82,.82,.67),vec3(.25,.51,.69),pow(h,.5));
                float glow=pow(max(dot(d,normalize(vec3(-.60,.39,.48))),0.),15.);
                c+=vec3(.20,.14,.05)*glow;gl_FragColor=vec4(c,1.);
                #include <colorspace_fragment>
            }`
        }));
        sky.renderOrder=-5; scene.add(sky);
        scene.add(new THREE.HemisphereLight(0xe0eeff,0xd3b58c,1.50));
        const sun=new THREE.DirectionalLight(0xffe4b9,2.25);
        sun.position.set(-57,74,53); sun.target.position.set(-4,0,0);
        scene.add(sun,sun.target);
        sun.castShadow=true;
        const shadowSize=mobile ? 768 : 1536;
        sun.shadow.mapSize.set(shadowSize,shadowSize);
        Object.assign(sun.shadow.camera,{left:-62,right:62,top:48,bottom:-48,near:1,far:205});
        sun.shadow.camera.updateProjectionMatrix();
        sun.shadow.normalBias=.035; sun.shadow.bias=-.00016;
    }

    function roadGrain() {
        const road=model.getObjectByName('Roads_crossings_and_sidewalks');
        const mat=road.material.clone();
        // Fine pavement variation in local metres, faded away in the distance.
        mat.onBeforeCompile=shader=>{
            shader.vertexShader='varying vec3 roadPos;\n'+shader.vertexShader
                .replace('#include <begin_vertex>','#include <begin_vertex>\nroadPos=position;');
            shader.fragmentShader='varying vec3 roadPos;\n'+shader.fragmentShader
                .replace('#include <color_fragment>',`#include <color_fragment>
                    vec2 rp=roadPos.xz;
                    float coarse=sin(rp.x*3.7+sin(rp.y*.91))*sin(rp.y*2.3+rp.x*.31);
                    float hash=fract(sin(dot(floor(rp*27.),vec2(12.9898,78.233)))*43758.5453);
                    float distanceFade=1.-smoothstep(16.,74.,length(rp-cameraPosition.xz));
                    diffuseColor.rgb*=1.+(.045*coarse+.18*(hash-.5))*distanceFade;
                    float striping=sin(rp.x*.075+rp.y*1.67)*.5+.5;
                    if(abs(rp.y)<7.8)diffuseColor.rgb*=1.-.10*striping;`);
        };
        road.material=mat;
    }

    function leaves() {
        // An instanced alpha-tested branch adds a perforated silhouette and
        // small sunlit leaf edges while keeping all trees in one draw call.
        const centers=JSON.parse(model.getObjectByName('Park_trees_benches_lamps_and_signals').userData.crowns);
        let seed=1601;
        function random(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;}
        const c=document.createElement('canvas');c.width=256;c.height=256;
        const ctx=c.getContext('2d');
        const colors=['#476841','#587443','#76904e','#889d5e','#6e8b53','#46614d','#94aa68'];
        for(let stem=0;stem<25;stem++){
            const a=random()*Math.PI*2,span=45+random()*81;
            const dx=Math.cos(a),dy=Math.sin(a),baseX=123+random()*17,baseY=120+random()*18;
            ctx.beginPath();ctx.strokeStyle='#64734a';ctx.lineWidth=1.4;
            ctx.moveTo(baseX,baseY);ctx.lineTo(baseX+dx*span,baseY+dy*span);ctx.stroke();
            for(let j=0;j<20;j++){
                const offset=j%2?1:-1;
                const progress=.16+.80*j/20;
                const dist=span*progress;
                const side=(1-progress*.6)*(4+random()*13)*offset;
                const x=baseX+dx*dist-dy*side, y=baseY+dy*dist+dx*side;
                const length=3+random()*7;
                ctx.beginPath();ctx.ellipse(x,y,length*1.2,length*.48,a+offset*(.46+random()*.45),0,Math.PI*2);
                ctx.fillStyle=colors[Math.floor(random()*colors.length)];ctx.fill();
            }
        }
        const tex=new THREE.CanvasTexture(c);tex.colorSpace=THREE.SRGBColorSpace;
        const material=new THREE.MeshLambertMaterial({map:tex,alphaTest:.34,side:THREE.DoubleSide});
        const crowd=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),material,centers.length*32);
        const object=new THREE.Object3D();let i=0;
        for(const [x,y,h] of centers){
            for(let j=0;j<32;j++){
                const theta=j*2.39996, v=.95-1.91*j/31;
                const radius=Math.sqrt(1-v*v)*(2.91+random()*.39);
                object.position.set(x+Math.cos(theta)*radius,h+v*1.51,-y+Math.sin(theta)*radius);
                object.rotation.set(random()*.69-.35,-theta+Math.PI/2,random()*1.6-.8);
                const size=1.9+random()*.62;
                object.scale.set(size,size*.79,1);object.updateMatrix();crowd.setMatrixAt(i++,object.matrix);
            }
        }
        crowd.receiveShadow=true; scene.add(crowd);
    }

    async function shopGlass() {
        const texture=await new THREE.TextureLoader().loadAsync('shopfronts.jpg');
        texture.colorSpace=THREE.SRGBColorSpace;
        texture.anisotropy=Math.min(4,gpu.capabilities.getMaxAnisotropy());
        const materials=[];
        for(let i=0;i<4;i++){
            const panel=texture.clone();panel.wrapS=THREE.RepeatWrapping;
            panel.repeat.set(1,.65);panel.offset.set(i*.25,.07);
            panel.needsUpdate=true;
            materials.push(new THREE.MeshBasicMaterial({map:panel,color:0xdcd6c8}));
        }
        const geometry=new THREE.PlaneGeometry(7.68,2.60);
        const storefronts=JSON.parse(model.getObjectByName('Arcades_balconies_glazing_and_shops').userData.shop_x);
        for(const [k,x] of storefronts.entries()){
            const shop=new THREE.Mesh(geometry,materials[k%4]);
            shop.position.set(x,1.62,-12.90);model.add(shop);
        }
    }

    function aim() {
        if (!camera) return;
        const frame=frames[angle];
        camera.position.fromArray(frame.eye);
        const target=new THREE.Vector3().fromArray(frame.target);
        const direction=target.sub(camera.position);
        const sphere=new THREE.Spherical().setFromVector3(direction);
        sphere.theta+=yaw;
        sphere.phi=THREE.MathUtils.clamp(sphere.phi+pitch,.28,2.35);
        target.setFromSpherical(sphere).add(camera.position);
        camera.lookAt(target);
        camera.fov=frame.fov+(width<height ? 13 : 0);
        camera.updateProjectionMatrix();
        gpu.render(scene,camera);
    }

    function resize() {
        if (!gpu || !host.clientWidth || !host.clientHeight) return;
        width=host.clientWidth; height=host.clientHeight;
        gpu.setSize(width,height,false); camera.aspect=width/height; aim();
    }

    function pointerLook(canvas) {
        let drag=null;
        canvas.addEventListener('pointerdown',e=>{
            if (!e.isPrimary) return;
            drag=[e.clientX,e.clientY,yaw,pitch];
            canvas.setPointerCapture(e.pointerId);
        });
        canvas.addEventListener('pointermove',e=>{
            if (!drag || !e.isPrimary) return;
            yaw=THREE.MathUtils.clamp(drag[2]-(e.clientX-drag[0])*.0034,-1.30,1.30);
            pitch=THREE.MathUtils.clamp(drag[3]-(e.clientY-drag[1])*.0025,-.45,.35); aim();
        });
        const stop=()=>{drag=null;};
        canvas.addEventListener('pointerup',stop); canvas.addEventListener('pointercancel',stop);
    }

    function build() {
        if(!window.THREE || !THREE.GLTFLoader || !THREE.DRACOLoader) throw new Error('renderer');
        gpu=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power'});
        gpu.setPixelRatio(Math.min(window.devicePixelRatio || 1,mobile ? 1.15 : 1.5));
        gpu.outputColorSpace=THREE.SRGBColorSpace;
        gpu.toneMapping=THREE.ACESFilmicToneMapping; gpu.toneMappingExposure=.95;
        gpu.shadowMap.enabled=true; gpu.shadowMap.type=THREE.PCFSoftShadowMap;
        host.append(gpu.domElement);
        scene=new THREE.Scene();
        camera=new THREE.PerspectiveCamera(54,1,.1,1200);
        lighting(); pointerLook(gpu.domElement);
        new ResizeObserver(resize).observe(host);
        decoder=new THREE.DRACOLoader();
        decoder.setWorkerLimit(2);
        decoder.setDecoderPath('/inc/javascript/three.js/r155/libs/draco/gltf/');
        return new THREE.GLTFLoader().setDRACOLoader(decoder).loadAsync('park-edge.glb').then(async asset=>{
            model=asset.scene; scene.add(model);
            model.traverse(part=>{
                if(!part.isMesh)return;
                part.receiveShadow=true;
                part.castShadow=part.name!=='Roads_crossings_and_sidewalks';
            });
            bus=model.getObjectByName('Bus'); sedan=model.getObjectByName('Car');
            walkers=[0,1,2].map((n)=>({
                root:model.getObjectByName('Walker_'+n),
                legs:[0,1].map(j=>model.getObjectByName('Leg'+n+j)),
                arms:[0,1].map(j=>model.getObjectByName('Arm'+n+j))
            }));
            const names=['日光書屋','晴日商行','山丘茶所','常青藥局','南風咖啡','花與樹','禾日麵包'];
            const storefronts=JSON.parse(model.getObjectByName('Arcades_balconies_glazing_and_shops').userData.shop_x);
            for(const [k,x] of storefronts.entries()){
                const bg=['#326f68','#845849','#686e4a','#8f7948','#416c75','#825b48'][k%6];
                sign(names[k%names.length],7.50,.58,'#f3e4bd',bg,[x,3.48,-12.84],model);
            }
            sign('市  政  北  五  路',2.22,.48,'#f0ead6','#387458',[-87.475,4.62,-7.9],model);
            sign('市區　示範線',1.75,.24,'#ffd779','#2e3934',[5.62,2.48,0],bus,Math.PI/2);
            sign('TAICHUNG　台中',4.75,.39,'#f0e4ba','#21736c',[-1.0,.86,1.29],bus);
            sign('TAICHUNG　台中',4.75,.39,'#f0e4ba','#21736c',[-1.0,.86,-1.29],bus,Math.PI);
            sign('市政北五路',.57,.32,'#f7efd5','#387458',[-11.8,2.66,9.18],model);
            roadGrain(); leaves();
            try { await shopGlass(); } catch { /* Original modeled shop windows remain visible. */ }
            updateActors(); resize();
            decoder.dispose(); decoder=null;
            info.hidden=true; switcher.hidden=false; status='ready';
            if(active)start();
            return true;
        });
    }

    function wrap(value,min,max){return ((value-min)%(max-min)+(max-min))%(max-min)+min;}
    function updateActors() {
        // Right-hand traffic. Turning points for the pedestrians lie beyond
        // the camera's focal area. The bus and car wrap outside the street set.
        bus.position.set(wrap(-11-clockTime*5.6,-175,175),.035,-2.7);
        bus.rotation.y=Math.PI;
        sedan.position.set(wrap(-22+clockTime*6.4,-175,175),.035,3.1);
        walkers.forEach((p,i)=>{
            const t=clockTime*(.93+.10*i)+[30,45,55][i];
            const phase=wrap(t,0,250),reverse=phase>=125;
            const x=-57+(reverse?250-phase:phase);
            const north=i===2;
            let ground=.17;
            if(north){
                const distance=Math.min(Math.abs(x-.157)-4.4,Math.abs(x-62.587)-5.2);
                ground=.055+.115*THREE.MathUtils.clamp(distance/.52,0,1);
            }
            p.root.position.set(x,ground,north?-10.7:9.0+i*.52);
            p.root.rotation.y=reverse?Math.PI:0;
            const stride=Math.sin(t*5.35+i*.79);
            for(let j=0;j<2;j++){
                const sign=j ? -1 : 1;
                p.legs[j].rotation.z=sign*stride*.31;
                p.arms[j].rotation.z=-sign*stride*.37;
            }
        });
    }
    function loop(now) {
        raf=0;
        if(!active || !model || document.hidden)return;
        if(lastTime) clockTime+=Math.min((now-lastTime)*.001,.08);
        lastTime=now;
        updateActors(); gpu.render(scene,camera);
        if(!reduced)raf=requestAnimationFrame(loop);
    }
    function stop() {cancelAnimationFrame(raf);raf=0;lastTime=0;}
    function start() {
        stop();
        if(active && model && !document.hidden)raf=requestAnimationFrame(loop);
    }
    function nextCamera() {
        if(!model)return;
        angle=(angle+1)%frames.length; yaw=0; pitch=0; aim();
        switcher.setAttribute('aria-label','目前鏡位 '+(angle+1)+'，切換街景鏡位');
    }
    function resume() {
        active=true;
        if(!loading) {
            status='loading';
            loading=Promise.resolve().then(build).catch(()=>{
                decoder?.dispose(); gpu?.dispose(); host.replaceChildren();
                const fallback=document.getElementById('fallback');
                fallback.src='../art/street.jpg'; fallback.style.display='block';
                info.textContent='街景模型未能載入，目前顯示美術概念圖。'; info.hidden=false;
                status='fallback';return false;
            });
        }
        if(model){resize();start();}
        return loading;
    }
    window.ParkStreet={resume,pause(){active=false;stop();},nextCamera,
        setReducedMotion(value){reduced=Boolean(value);start();},
        get status(){return status;},get cameraIndex(){return angle;},
        get simulatedSeconds(){return clockTime;}};
    switcher.addEventListener('click',nextCamera);
    document.addEventListener('visibilitychange',()=>document.hidden?stop():start());
    // Standalone inspection of the same runtime remains available.
    if(window.parent===window)resume();
})();
