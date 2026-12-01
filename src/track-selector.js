import {CIRCUITS, blueprint} from './circuits.js';

const storageKey = 'sproto.racing.circuit.v1';
export function savedCourse() {
  let id;
  try { id = localStorage.getItem(storageKey); } catch {}
  return CIRCUITS.find(course => course.id === id) ?? CIRCUITS[0];
}

export const courseImage = id => import.meta.env.BASE_URL + 'circuits/' + id + '.webp';

function drawOutline(canvas, nodes) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  const xs = nodes.map(node => node.p.x), zs = nodes.map(node => node.p.z);
  const left = Math.min(...xs), top = Math.min(...zs);
  const dx = Math.max(...xs) - left, dz = Math.max(...zs) - top;
  const scale = Math.min((w - 32) / dx, (h - 32) / dz);
  const x = node => (w - dx * scale) / 2 + (node.p.x - left) * scale;
  const y = node => (h - dz * scale) / 2 + (node.p.z - top) * scale;
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = '#d5ee7a'; ctx.lineWidth = 5; ctx.lineJoin = 'round';
  ctx.beginPath();
  nodes.forEach((node, i) => { if (!i) ctx.moveTo(x(node), y(node)); else ctx.lineTo(x(node), y(node)); });
  ctx.closePath(); ctx.stroke();
  ctx.fillStyle = '#fff4e8'; ctx.fillRect(x(nodes[0])-7, y(nodes[0])-7, 14, 14);
  ctx.fillStyle = '#ff7045'; ctx.fillRect(x(nodes[0])-5, y(nodes[0])-5, 10, 10);
}

export function mountTrackSelector(initial, onSelect) {
  const entries = document.getElementById('circuits');
  const routes = new Map();
  const choose = course => {
    for (const button of entries.children) button.setAttribute('aria-pressed', String(button.dataset.track === course.id));
    const {nodes, length} = routes.get(course.id);
    document.getElementById('course-name').textContent = course.name;
    document.getElementById('course-spec').textContent = (length/1000).toFixed(2) + ' km · ' + course.names.length + ' sectors';
    const image = document.getElementById('course-image');
    image.src = courseImage(course.id); image.alt = course.name + ' circuit preview';
    const map = document.getElementById('course-map');
    map.setAttribute('aria-label', course.name + ' route. Orange square marks the start.');
    drawOutline(map, nodes);
    document.querySelector('.mode-course').textContent = course.name + ' / ' + (length/1000).toFixed(2) + ' km';
    onSelect(course);
  };
  for (const course of CIRCUITS) {
    routes.set(course.id, blueprint(course));
    const button = document.createElement('button');
    button.dataset.track = course.id;
    button.innerHTML = '<span>' + course.number + '</span><b>' + course.name + '</b>';
    button.onclick = () => {
      choose(course);
      try { localStorage.setItem(storageKey, course.id); } catch {}
    };
    entries.append(button);
  }
  choose(initial);
}
