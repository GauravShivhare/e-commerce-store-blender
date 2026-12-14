// All coordinates use the same X/Z floor plane as the room and product slots.
const halfWidth = 2.99;
const halfLength = 6.85;
const clearance = .19;

function crosses(start, end, box) {
  let near = 0, far = 1;
  for (const axis of ['x', 'z']) {
    const delta = end[axis] - start[axis];
    const min = axis === 'x' ? box.minX : box.minZ;
    const max = axis === 'x' ? box.maxX : box.maxZ;
    if (Math.abs(delta) < .000001) {
      if (start[axis] < min || start[axis] > max) return false;
      continue;
    }
    const t1 = (min - start[axis]) / delta;
    const t2 = (max - start[axis]) / delta;
    near = Math.max(near, Math.min(t1, t2));
    far = Math.min(far, Math.max(t1, t2));
    if (near > far) return false;
  }
  return true;
}

export function createFloor(obstacles) {
  const walls = obstacles.map(box => ({
    minX: box.minX - clearance, maxX: box.maxX + clearance,
    minZ: box.minZ - clearance, maxZ: box.maxZ + clearance
  }));
  function blocked(x, z) {
    return Math.abs(x) > halfWidth - clearance || Math.abs(z) > halfLength - clearance ||
      walls.some(b => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ);
  }
  const clear = (a,b) => !walls.some(box => crosses(a,b,box));
  const corners = [];
  for (const b of walls) {
    for (const x of [b.minX - .025, b.maxX + .025]) {
      for (const z of [b.minZ - .025, b.maxZ + .025]) {
        if (!blocked(x,z)) corners.push({x,z});
      }
    }
  }

  // Find the shortest walk along mutually visible corners, retaining a shoulder
  // clearance on every segment. The small graph is evaluated only on a new tap.
  function route(start, goal) {
    if (blocked(goal.x,goal.z)) return [];
    if (clear(start,goal)) return [goal];
    const nodes = [start, goal, ...corners];
    const lengths = nodes.map(() => Infinity);
    const previous = new Map(), visited = new Set();
    lengths[0] = 0;
    while (true) {
      let next = -1, best = Infinity;
      for (let i=0; i<nodes.length; i++) {
        if (!visited.has(i) && lengths[i] < best) {
          next = i;
          best = lengths[i];
        }
      }
      if (next < 0) return [];
      if (next === 1) break;
      visited.add(next);
      const a = nodes[next];
      for (let i=0; i<nodes.length; i++) {
        if (visited.has(i)) continue;
        const b = nodes[i];
        const length = best + Math.hypot(a.x-b.x,a.z-b.z);
        if (length >= lengths[i] || !clear(a,b)) continue;
        lengths[i] = length;
        previous.set(i,next);
      }
    }
    const path = [];
    for (let i=1; i!==0; i=previous.get(i)) path.unshift(nodes[i]);
    return path;
  }
  return {blocked,route};
}

export function createMap(canvas, goTo) {
  const ctx = canvas.getContext('2d');
  const plan = new Image();
  // Blender's orthographic plan spans 15.30 m vertically, centred on the origin.
  const scale = canvas.height / 15.30;
  const px = x => canvas.width * .5 + x * scale;
  const py = z => canvas.height * .5 + z * scale;
  let player, direction, stops;
  function draw(position, yaw, path) {
    player = position; direction = yaw; stops = path;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    if (plan.naturalWidth) {
      ctx.drawImage(plan,0,0,canvas.width,canvas.height);
    }
    const x = px(position.x), y = py(position.z);
    if (path.length) {
      ctx.beginPath();
      ctx.moveTo(x,y);
      for (const stop of path) ctx.lineTo(px(stop.x),py(stop.z));
      ctx.lineWidth = 4; ctx.strokeStyle = '#694d26'; ctx.setLineDash([7,5]); ctx.stroke();
      ctx.setLineDash([]);
      const destination = path.at(-1);
      ctx.beginPath();
      ctx.arc(px(destination.x),py(destination.z),7,0,2*Math.PI);
      ctx.fillStyle = '#815512'; ctx.fill();
    }
    ctx.save();
    ctx.translate(x,y); ctx.rotate(-yaw);
    ctx.beginPath(); ctx.moveTo(0,0); ctx.arc(0,0,47,-2.2,-.94); ctx.closePath();
    ctx.fillStyle = '#364d3670'; ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0,-16); ctx.lineTo(11,11); ctx.lineTo(0,7);ctx.lineTo(-11,11);ctx.closePath();
    ctx.lineWidth=4; ctx.strokeStyle='#fff'; ctx.stroke();
    ctx.fillStyle='#25442e'; ctx.fill();ctx.restore();
  }
  plan.onload=()=>{ if (player) draw(player,direction,stops); };
  plan.src='/art/walk-plan.png';
  canvas.addEventListener('click',event=>{
    const rect=canvas.getBoundingClientRect();
    goTo({
      x: ((event.clientX-rect.left)/rect.width-.5)*canvas.width/scale,
      z: ((event.clientY-rect.top)/rect.height-.5)*canvas.height/scale
    });
  });
  return draw;
}
