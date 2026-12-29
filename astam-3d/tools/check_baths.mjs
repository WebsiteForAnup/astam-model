// Offline smoke test using the same height sampler, footprint geometry and motion limits as walk mode.
import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {floorSheets,decodeField} from '../src/irradiance.js';
import {borders} from '../src/landscape.js';
import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import {checkAccess} from './check_access.mjs';
import {GLTFLoader} from '../vendor/jsm/loaders/GLTFLoader.js';
import {fittings} from '../src/fittings.js';
import {forestSites} from '../src/trees.js';
import {createGround} from '../src/terrain.js';
import {roadsideLinks} from '../src/earth.js';
import {playView} from '../src/play.js';
import {inside,makeRoute,buildSite} from '../src/site.js';

const read=file=>fs.readFileSync(new URL('../data/'+file,import.meta.url));
const world=JSON.parse(read('world.json'));
world.neighborhood=JSON.parse(read('neighborhood.json'));
for(const g of world.grids){
  const blob=read(g.file);
  if(g.mask)g.fields=new Uint8Array(read(g.mask));
  g.values=new Float32Array(blob.buffer,blob.byteOffset,blob.length/4);
  g.maxX=g.minX+(g.width-1)*g.step;
  g.maxZ=g.minZ+(g.height-1)*g.step;
  assert.equal(g.values.length,g.width*g.height);
  assert.ok(g.values.every(Number.isFinite));
}
const scene=new T.Scene();
const material=new T.MeshBasicMaterial();
material.userData.meters=1;
const modelBytes=read('art/astam_fittings.glb');
const gltf=await new GLTFLoader().parseAsync(modelBytes.buffer.slice(modelBytes.byteOffset,modelBytes.byteOffset+modelBytes.length),'');
const parts=new Map(gltf.scene.children.map(o=>[o.name,o]));
assert.deepEqual([...parts.keys()].sort(),['Bedding','Bedside','Lantern','Pendant','Portal','Rug','Swing']);
for(const model of parts.values()){
  for(const mesh of model.children){
    const attr=mesh.geometry.attributes;
    for(const key of ['position','normal','color','uv']){
      assert.equal(attr[key].count,attr.position.count);
      assert(attr[key].array.every(Number.isFinite),model.name+' invalid '+key);
    }
  }
}
const extents=name=>new T.Box3().setFromObject(parts.get(name));
assert(extents('Portal').min.y+2.544>1.9,'Portal head clearance');
assert(Math.abs(extents('Lantern').min.y)<.001,'Lantern must rest on plinth');
assert(extents('Bedding').min.y>.04,'Duvet above the floor');
const mats=new Proxy({images:{},timber:new T.MeshBasicMaterial({side:T.DoubleSide}),fittings:fittings(gltf,{})},{get:(target,key)=>target[key]??material});
const ground=createGround(scene,world.grids,mats);
const route=makeRoute(world,ground);
world.fan=true; world.farm=true; const site=buildSite(scene,world,ground,route,mats,{direction:new T.Vector3()});
import {foundation} from '../src/lodges.js';
const observers=[];
for(const f of [...world.buildings,...world.zones.filter(f=>[6,7].includes(f.id))]){
  const floors=f.status?1:f.id===11?3:[7,8,13].includes(f.id)?2:1;
  const base=foundation(f.ring,ground);
  for(let i=1;i<f.ring.length;i++){
    const [x,z]=f.ring[i-1],[u,v]=f.ring[i];
    for(let t=0;t<1;t+=1/Math.ceil(Math.hypot(u-x,v-z))){
      for(let k=0;k<floors;k++)observers.push([f.name,x+t*(u-x),base+3.1*k+1.75,z+t*(v-z)]);
    }
  }
}
for(const [x,z] of site.trails)for(const d of [-.65,0,.65]) observers.push(['path',x+d,site.walkFloor(x+d,z)+1.75,z]);
for(const x of [-29.3,-21.04]){
 const z=24.32,y=Math.max(...[-1,1].flatMap(i=>[-1,1].map(j=>ground.floor(x+i*1.61,z+j*3.39))))+.12;
 const screens=site.picks.find(g=>g.userData.feature.name.includes('bathing')).children.filter(o=>o.material===mats.timber);
 const ray=new T.Raycaster();
 function clear(start,end){
   const dir=end.clone().sub(start);
   ray.far=dir.length();
   ray.set(start,dir.normalize());
   return !ray.intersectObjects(screens,false).length;
 }
 const exposed=new Map();
 for(const [name,u,h,v] of observers){
   const eye=new T.Vector3(u,h,v);
   for(const [dz,heights] of [[-1.2,[.6,.95,1.45]],[1.19,[.55,1.15,1.75]]]){
     for(const dx of [-.35,0,.35])for(const dy of heights){
       if(clear(new T.Vector3(x+dx-(dz>0?.46:0),y+dy,z+dz),eye)){
         exposed.set(name+Math.round(Math.atan2(u-x,z-v)*18/Math.PI),[u,h,v,dx,dy,dz].map(n=>+n.toFixed(2)));
       }
     }
   }
 }
 const seat=new T.Vector3(x,y+1,z-1.2),view=[];
 for(let a=-45;a<=15;a++){
   const theta=a*Math.PI/180;
   if(clear(seat,seat.clone().add(new T.Vector3(Math.sin(theta)*100,15,-Math.cos(theta)*100))))view.push(a);
 }
 console.log(x,observers.length,[...exposed],exposed.get('path'),view);
}
