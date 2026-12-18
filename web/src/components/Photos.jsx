import { useEffect, useRef, useState } from 'react';
import { shotList, boxTitle, uid, captionFor } from '../lib/model.js';
import { resizePhoto, thumbUrl } from '../lib/photo.js';
import { putPhoto, deletePhoto, patchJob } from '../lib/db.js';

// Deleting a photo the server already has: queue the deletion for the next sync.
async function removePhoto(job, p) {
  await deletePhoto(p.id);
  if (p.uploaded && job.sync?.mode === 'installer') {
    await patchJob(job.id, j => ({ ...j, sync: { ...j.sync, deletedPhotos: [...(j.sync.deletedPhotos || []), p.id] } }));
  }
}
const edited = () => ({ uploaded: false, editedAt: new Date().toISOString() });
import Sketch from './Sketch.jsx';

const thumbs = new Map(); // photo id -> data URL (session cache)

function Thumb({ p, onDelete, onNote, onMarkup }) {
  const [url, setUrl] = useState(thumbs.get(p.id));
  useEffect(() => { if (!url) thumbUrl(p.blob).then(u => { thumbs.set(p.id, u); setUrl(u); }); }, [p.id]);
  return (
    <div className="thumb">
      {url ? <img src={url} alt="" onClick={() => window.open(URL.createObjectURL(p.blob))} /> : <div className="ph" />}
      <div className="thumb-bar">
        <button className="ghost xs" onClick={() => { const n = prompt('Note for the caption:', p.note || ''); if (n != null) onNote(n); }}>{p.note ? '✎ note' : '+ note'}</button>
        <button className="ghost xs" onClick={onMarkup}>Mark up</button>
        <button className="ghost xs danger" onClick={() => confirm('Delete this photo?') && onDelete()}>×</button>
      </div>
      {p.note && <div className="small muted clip">{p.note}</div>}
    </div>
  );
}

export default function Photos({ job, photos, reload, focusBox }) {
  const [busy, setBusy] = useState('');
  const [sketch, setSketch] = useState(null); // { box, background?, replace? }
  const file = useRef(null);
  const pending = useRef(null);

  async function add(files, box, shot) {
    const list = [...files];
    for (const [i, f] of list.entries()) {
      setBusy(`Saving photo ${i + 1} of ${list.length}…`);
      const { blob, w, h } = await resizePhoto(f);
      const seq = photos.filter(p => p.boxId === box.id && p.shot === shot).length + i;
      await putPhoto({ id: uid(), jobId: job.id, boxId: box.id, shot, seq, w, h, blob, note: '', caption: captionFor(job, box, shot), takenAt: new Date().toISOString(), uploaded: false });
    }
    setBusy(''); reload();
  }
  function pick(box, shot, camera) {
    pending.current = { box, shot };
    file.current.multiple = !camera;
    if (camera) file.current.setAttribute('capture', 'environment'); else file.current.removeAttribute('capture');
    file.current.click();
  }
  async function saveSketch({ blob, w, h }) {
    const { box, replace } = sketch;
    if (replace) await putPhoto({ ...replace, blob, w, h, markedUp: true, ...edited() });
    else await putPhoto({ id: uid(), jobId: job.id, boxId: box.id, shot: 'sketch', seq: photos.filter(p => p.boxId === box.id && p.shot === 'sketch').length, w, h, blob, note: '', caption: `${boxTitle(box)}: drawing`, takenAt: new Date().toISOString(), uploaded: false });
    thumbs.delete(replace?.id);
    setSketch(null); reload();
  }

  if (sketch) return <Sketch background={sketch.background} onSave={saveSketch} onCancel={() => setSketch(null)} />;

  const boxes = focusBox ? job.boxes.filter(b => b.id === focusBox) : job.boxes;
  const jobBox = { id: 'job', name: 'Job', openings: [], lineups: [] };

  return (
    <div className="stack">
      <input ref={file} type="file" accept="image/*" hidden onChange={e => { const { box, shot } = pending.current; add(e.target.files, box, shot); e.target.value = ''; }} />
      {busy && <div className="banner">{busy}</div>}
      <p className="muted small">KPS order: front door first, then clockwise from the inside left wall. Photos are saved on this phone at 2560 px and sent to the server when there's signal.</p>
      {boxes.map(b => {
        const shots = shotList(b);
        const done = shots.filter(s => s.required && photos.some(p => p.boxId === b.id && p.shot === s.key)).length;
        const need = shots.filter(s => s.required).length;
        return (
          <section className="card" key={b.id}>
            <div className="row between"><h3>{boxTitle(b)}</h3><span className={`pill ${done === need ? 'ok' : ''}`}>{done}/{need} required</span></div>
            {shots.map(s => {
              const mine = photos.filter(p => p.boxId === b.id && p.shot === s.key).sort((a, c) => a.seq - c.seq);
              return (
                <div className={`shot${mine.length ? ' has' : ''}`} key={s.key}>
                  <div className="row between wrap gap">
                    <div><span className="tick">{mine.length ? '✓' : s.required ? '○' : '·'}</span> {s.label}{s.dis ? <span className="muted small"> · DIS #{s.dis}</span> : ''}</div>
                    <div className="row gap">
                      {s.key === 'sketch'
                        ? <><button className="xs primary" onClick={() => setSketch({ box: b })}>Draw</button><button className="xs" onClick={() => pick(b, s.key, true)}>Photo of paper</button></>
                        : <><button className="xs primary" onClick={() => pick(b, s.key, true)}>Camera</button><button className="xs" onClick={() => pick(b, s.key, false)}>Library</button></>}
                    </div>
                  </div>
                  {!!mine.length && <div className="thumbs">{mine.map(p => (
                    <Thumb key={p.id + (p.markedUp ? 'm' : '')} p={p}
                      onDelete={async () => { await removePhoto(job, p); reload(); }}
                      onNote={async note => { await putPhoto({ ...p, note, caption: captionFor(job, b, p.shot, note), ...edited() }); reload(); }}
                      onMarkup={() => setSketch({ box: b, background: p.blob, replace: p })} />
                  ))}</div>}
                </div>
              );
            })}
          </section>
        );
      })}
      {!focusBox && (
        <section className="card">
          <h3>Signed SRO</h3>
          <div className="shot">
            <div className="row between"><div>Photo of the signed SRO</div><div className="row gap"><button className="xs primary" onClick={() => pick(jobBox, 'signed-sro', true)}>Camera</button><button className="xs" onClick={() => pick(jobBox, 'signed-sro', false)}>Library</button></div></div>
            <div className="thumbs">{photos.filter(p => p.boxId === 'job').map(p => <Thumb key={p.id} p={p} onDelete={async () => { await removePhoto(job, p); reload(); }} onNote={() => {}} onMarkup={() => {}} />)}</div>
          </div>
        </section>
      )}
    </div>
  );
}
