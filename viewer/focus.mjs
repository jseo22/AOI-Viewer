// Model-space framing. No assumptions about the original shoe's axis or scale.
export function buildFocusTargets(samples, center, size) {
  const targets = new Map();
  for (let id=1;id<=9;id++) {
    const own=samples.filter(p=>p.id===id && p.opacity>=.1);
    if(!own.length)continue;
    let weight=0;const target=[0,0,0];
    for(const p of own){weight+=p.opacity;for(let a=0;a<3;a++)target[a]+=p.xyz[a]*p.opacity;}
    for(let a=0;a<3;a++)target[a]/=weight;
    const outward=normalize(target.map((v,a)=>v-center[a]));
    let best=-Infinity,direction=outward;
    // Evaluate coarse visibility from candidate directions so the opposite side
    // cannot win just because a part's centroid happens to be near the center.
    for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++) {
      if(!x&&!y&&!z)continue;
      const d=normalize([x,y,z]),u=normalize(cross(d,Math.abs(d[1])<.9?[0,1,0]:[1,0,0])),v=cross(d,u);
      const bins=new Map();
      for(const p of samples){
        if(p.opacity<.1)continue;
        const rel=p.xyz.map((n,a)=>n-center[a]);
        const key=Math.floor(dot(rel,u)/size*64)+','+Math.floor(dot(rel,v)/size*64);
        const depth=dot(rel,d),old=bins.get(key);
        if(!old||depth>old.depth)bins.set(key,{depth,id:p.id,weight:p.opacity});
      }
      let visible=0;for(const p of bins.values())if(p.id===id)visible+=p.weight;
      const score=visible*(1+.15*Math.max(0,dot(d,outward)));
      if(score>best){best=score;direction=d;}
    }
    let radius=0;for(const p of own)radius=Math.max(radius,Math.hypot(...p.xyz.map((n,a)=>n-target[a])));
    targets.set(id,{target,direction,radius:Math.max(radius,size*.08)});
  }
  return targets;
}
function dot(a,b){return a.reduce((s,v,i)=>s+v*b[i],0);}
function cross(a,b){return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];}
function normalize(a){const n=Math.hypot(...a);return n>1e-9?a.map(v=>v/n):[1,0,0];}
