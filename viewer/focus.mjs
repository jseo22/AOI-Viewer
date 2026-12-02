// Ported from momentum-experiment app.js prepareSurveyCameraViews (2026-12-02).
export function buildFocusTargets(samples,pivot,size) {
 const fitDistance=size*1.8,views=new Map();
 views.set(0,{target:[...pivot],position:pivot.map((n,a)=>n+(a===1?-fitDistance:0))});
 for(let id=1;id<=9;id++){
  const own=samples.filter(p=>p.id===id);if(!own.length)continue;
  const center=[0,0,0];for(const p of own)for(let a=0;a<3;a++)center[a]+=p.xyz[a]/own.length;
  let target=[...center],direction=center.map((v,a)=>v-pivot[a]);
  if(direction.reduce((s,v)=>s+v*v,0)<.000001)direction=[0,-1,0];
  direction=normalize(direction);direction=normalize(direction.map((v,a)=>v*.7+(a===1?-.3:0)));
  if(id===9){direction=normalize([-1,-.35,.65]);target=[...pivot];}
  else if(id===6){direction=normalize([-1,-.35,-1]);target=center.map((v,a)=>(v+pivot[a])*.5);}
  else if(id===5){direction=normalize([-1,-.2,.35]);target=[...pivot];}
  else if(id===8){direction=normalize([-1,-.2,-1]);target=center.map((v,a)=>(v+pivot[a])*.5);}
  views.set(id,{target,position:target.map((v,a)=>v+direction[a]*fitDistance*.4)});
 }
 return views;
}
function normalize(a){const n=Math.hypot(...a);return a.map(v=>v/n);}
