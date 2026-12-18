// Markup layer (Phase 1): pen, straight line, arrow, text and eraser on a grid or on top of a photo.
// Works with finger, stylus or mouse. Saves a JPEG into the box's photos as the box drawing.
import { useEffect, useRef, useState } from 'react';

const COLORS = ['#111111', '#D14343', '#1E5AD1', '#1A8F3A'];
// Page follows the screen when opened: portrait phone -> portrait page (3:4), else landscape (4:3).
const portrait = () => typeof window !== 'undefined' && window.innerHeight > window.innerWidth;

export default function Sketch({ background, onSave, onCancel }) {
  const canvas = useRef(null);
  const [tool, setTool] = useState('pen');
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(4);
  const [strokes, setStrokes] = useState([]);
  const [bg, setBg] = useState(null);
  const [dims, setDims] = useState(() => (portrait() ? { w: 1500, h: 2000 } : { w: 2000, h: 1500 }));
  const live = useRef(null);

  useEffect(() => {
    if (!background) return;
    createImageBitmap(background).then(b => {
      const s = Math.min(2560 / b.width, 2560 / b.height, 1);
      setDims({ w: Math.round(b.width * s), h: Math.round(b.height * s) });
      setBg(b);
    });
  }, [background]);

  useEffect(() => { draw(); });

  function draw(extra) {
    const c = canvas.current; if (!c) return;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    if (bg) g.drawImage(bg, 0, 0, c.width, c.height);
    else {
      g.strokeStyle = '#dfe6ee'; g.lineWidth = 1;
      for (let x = 0; x <= c.width; x += 50) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, c.height); g.stroke(); }
      for (let y = 0; y <= c.height; y += 50) { g.beginPath(); g.moveTo(0, y); g.lineTo(c.width, y); g.stroke(); }
    }
    for (const s of extra ? [...strokes, extra] : strokes) paint(g, s);
  }

  function paint(g, s) {
    g.strokeStyle = g.fillStyle = s.color; g.lineWidth = s.size * (dims.w / 1000); g.lineCap = g.lineJoin = 'round';
    if (s.tool === 'erase') { g.strokeStyle = bg ? '#fff' : '#fff'; g.lineWidth = s.size * 6 * (dims.w / 1000); }
    if (s.tool === 'text') { g.font = `${s.size * 9 * (dims.w / 1000)}px Arial`; g.fillText(s.text, s.pts[0][0], s.pts[0][1]); return; }
    const p = s.pts;
    g.beginPath();
    if (s.tool === 'line' || s.tool === 'arrow') { g.moveTo(...p[0]); g.lineTo(...p[p.length - 1]); }
    else { g.moveTo(...p[0]); for (const q of p.slice(1)) g.lineTo(...q); }
    g.stroke();
    if (s.tool === 'arrow' && p.length > 1) {
      const [x1, y1] = p[0], [x2, y2] = p[p.length - 1], a = Math.atan2(y2 - y1, x2 - x1), L = g.lineWidth * 5;
      g.beginPath(); g.moveTo(x2, y2); g.lineTo(x2 - L * Math.cos(a - 0.45), y2 - L * Math.sin(a - 0.45));
      g.lineTo(x2 - L * Math.cos(a + 0.45), y2 - L * Math.sin(a + 0.45)); g.closePath(); g.fill();
    }
  }

  const pt = e => { const r = canvas.current.getBoundingClientRect(); return [(e.clientX - r.left) * (dims.w / r.width), (e.clientY - r.top) * (dims.h / r.height)]; };
  function down(e) {
    e.preventDefault();
    if (tool === 'text') {
      const text = prompt('Text to place:'); if (!text) return;
      setStrokes(s => [...s, { tool, color, size, text, pts: [pt(e)] }]); return;
    }
    canvas.current.setPointerCapture(e.pointerId);
    live.current = { tool, color, size, pts: [pt(e)] };
  }
  function move(e) { if (!live.current) return; live.current.pts.push(pt(e)); draw(live.current); }
  function up() { if (!live.current) return; const s = live.current; live.current = null; if (s.pts.length > 1 || s.tool === 'pen') setStrokes(x => [...x, s]); }

  async function save() {
    const blob = await new Promise(r => canvas.current.toBlob(r, 'image/jpeg', 0.9));
    onSave({ blob, w: dims.w, h: dims.h });
  }

  return (
    <div className="sketch">
      <div className="sketch-bar">
        {[['pen', 'Pen'], ['line', 'Line'], ['arrow', 'Arrow'], ['text', 'Text'], ['erase', 'Eraser']].map(([k, t]) =>
          <button key={k} className={tool === k ? 'on' : ''} onClick={() => setTool(k)}>{t}</button>)}
        <span className="sep" />
        {COLORS.map(c => <button key={c} className={`swatch${color === c ? ' on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />)}
        <select value={size} onChange={e => setSize(+e.target.value)}><option value={2}>Thin</option><option value={4}>Medium</option><option value={8}>Thick</option></select>
        <span className="sep" />
        <button onClick={() => setStrokes(s => s.slice(0, -1))} disabled={!strokes.length}>Undo</button>
        <button onClick={() => confirm('Clear the drawing?') && setStrokes([])} disabled={!strokes.length}>Clear</button>
        <span className="grow" />
        <button onClick={onCancel}>Cancel</button>
        <button className="primary" onClick={save}>Save drawing</button>
      </div>
      <div className="sketch-wrap">
        <canvas ref={canvas} width={dims.w} height={dims.h} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
      </div>
      <p className="muted small">Write every measurement in the box fields too: the checks read the fields, not the drawing.</p>
    </div>
  );
}
