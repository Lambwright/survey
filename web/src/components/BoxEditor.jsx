import { Text, Dim, YN, Choice, Check, Select, FinishList } from './ui.jsx';
import { KPS_TYPES, DOOR_TYPES, SEGMENT_KINDS, newOpening, newLineup, newSegment, boxTitle } from '../lib/model.js';
import { lineupMath } from '../lib/checks.js';
import { formatDim } from '../lib/dims.js';

const set = (obj, patch) => ({ ...obj, ...patch });

export default function BoxEditor({ job, box, onChange, onDelete, issues }) {
  const up = patch => onChange(set(box, patch));
  const f = k => ({ value: box[k], onChange: v => up({ [k]: v }) });
  const others = job.boxes.filter(b => b.id !== box.id && b.role === 'primary');
  const upOpening = (o, patch) => up({ openings: box.openings.map(x => (x.id === o.id ? set(x, patch) : x)) });
  const upLineup = (l, patch) => up({ lineups: box.lineups.map(x => (x.id === l.id ? set(x, patch) : x)) });

  return (
    <div className="stack">
      <FinishList />
      <Issues list={issues.filter(i => i.boxId === box.id && !i.ownerId)} />
      <section className="card">
        <h3>Box</h3>
        <div className="grid">
          <Text label="Name (as the store calls it)" {...f('name')} placeholder="Poultry and Deli Cooler" />
          <Select label="KPS box type" {...f('kpsType')} options={KPS_TYPES} />
          <Choice label="Role on the Scope Form" value={box.role} onChange={v => up({ role: v || 'primary' })} options={[['primary', 'Primary'], ['connecting', 'Connecting']]} />
          {box.role === 'connecting' && <Select label="Connects to" {...f('connectsTo')} options={others.map(b => [b.id, boxTitle(b)])} />}
        </div>
      </section>

      <section className="card">
        <h3>Finishes</h3>
        <div className="grid">
          <Text label="Interior finish" {...f('intFinish')} list="finishes" />
          <Text label="Exterior finish" {...f('extFinish')} list="finishes" />
          <Text label="Floor interior finish" {...f('floorIntFinish')} list="finishes" />
          <Text label="Floor exterior finish" {...f('floorExtFinish')} list="finishes" />
          <YN label="Cove base" {...f('coveBase')} />
          {box.coveBase && <Text label="Cove base finish" {...f('coveBaseFinish')} list="finishes" />}
          {box.coveBase && <Dim label="Cove base height" {...f('coveBaseHeight')} placeholder="5 1/2" />}
          <Text label="KYSOR serial (on the panel label)" {...f('kysorSerial')} />
        </div>
      </section>

      <section className="card">
        <h3>Size</h3>
        <p className="muted small">Inside the box. Type it the way the tape reads: 158 1/8, 13' 2 1/8", 208.42.</p>
        <div className="grid">
          <Dim label="Interior width" {...f('intWidth')} />
          <Dim label="Interior length" {...f('intLength')} />
          <Dim label="Interior height" {...f('intHeight')} />
          <Dim label="Exterior height" {...f('extHeight')} />
          <Dim label="Wall thickness" {...f('wallThick')} placeholder="4" />
          <Dim label="Top panel thickness" {...f('topThick')} placeholder="4" />
          <YN label="Battens on the box now" {...f('battens')} />
          <YN label="Drop ceiling outside the box" {...f('dropCeiling')} />
          {box.dropCeiling && <Dim label="Floor to drop ceiling" {...f('dropCeilingHeight')} />}
          <YN label="Concealed tops" {...f('concealedTops')} />
          <YN label="Windows" {...f('windows')} />
          {box.windows && <>
            <Dim label="Window length" {...f('windowLength')} />
            <Dim label="Window height" {...f('windowHeight')} />
            <Dim label="Window height from floor" {...f('windowFromFloor')} />
          </>}
        </div>
      </section>

      {box.openings.map((o, i) => (
        <section className="card" key={o.id}>
          <div className="row between"><h3>{o.name || `Door ${i + 1}`} <span className="muted small">Door Info Sheet{i === 0 ? ' · main door on the Scope Form' : ''}</span></h3>
            <button className="ghost danger" onClick={() => confirm(`Remove ${o.name}?`) && up({ openings: box.openings.filter(x => x.id !== o.id) })}>Remove</button></div>
          <Issues list={issues.filter(x => x.ownerId === o.id)} />
          <OpeningFields o={o} box={box} up={p => upOpening(o, p)} />
        </section>
      ))}

      {box.lineups.map(l => (
        <section className="card" key={l.id}>
          <div className="row between"><h3>{l.name} <span className="muted small">reach-in glass doors</span></h3>
            <button className="ghost danger" onClick={() => confirm(`Remove ${l.name}?`) && up({ lineups: box.lineups.filter(x => x.id !== l.id) })}>Remove</button></div>
          <Issues list={issues.filter(x => x.ownerId === l.id)} />
          <LineupFields l={l} up={p => upLineup(l, p)} />
        </section>
      ))}

      <div className="row gap wrap">
        <button onClick={() => up({ openings: [...box.openings, newOpening(box.openings.length + 1)] })}>+ Door</button>
        <button onClick={() => up({ lineups: [...box.lineups, newLineup(box.lineups.length + 1)] })}>+ Reach-in lineup</button>
      </div>

      <section className="card">
        <Text label="Notes for this box" {...f('notes')} multiline wide />
      </section>
      <button className="ghost danger" onClick={() => confirm(`Delete ${boxTitle(box)} and its data? Photos stay until you delete them.`) && onDelete()}>Delete box</button>
    </div>
  );
}

function OpeningFields({ o, box, up }) {
  const f = k => ({ value: o[k], onChange: v => up({ [k]: v }) });
  return (
    <div className="grid">
      <Text label="Name" {...f('name')} placeholder="Slide door" />
      <Text label="Which wall" {...f('wall')} placeholder="Front, aisle side" />
      <Select label="Door type" {...f('type')} options={DOOR_TYPES} />
      <Choice label="Slide / swing direction" {...f('direction')} options={['Left', 'Right', 'Both ways', 'Up']} />
      <Dim label="Opening width (the hole in the wall)" {...f('width')} />
      <Dim label="Opening height (the hole in the wall)" {...f('height')} />
      <Dim label="Door width (the door itself)" {...f('doorWidth')} />
      <Dim label="Door height (the door itself)" {...f('doorHeight')} />
      <Dim label="Left edge of opening to nearest wall or corner" {...f('clearLeft')} />
      <Dim label="Right edge of opening to nearest wall or corner" {...f('clearRight')} />
      <Text label="What's on each side" {...f('beside')} placeholder="Left: wall. Right: corner of the box" />
      <Text label="Door interior finish" {...f('intFinish')} list="finishes" placeholder={box.intFinish} />
      <Text label="Door exterior finish" {...f('extFinish')} list="finishes" placeholder={box.extFinish} />
      <Dim label="Wall thickness at door" {...f('wallThick')} placeholder={box.wallThick?.raw || '4'} />
      <Text label="Door manufacturer" {...f('manufacturer')} />
      <Text label="Model / serial #" {...f('modelSerial')} />
      <Text label="System (rack) #" {...f('rackNo')} placeholder="if available" />
      <Choice label="Jamb guard condition" {...f('jambGuard')} options={['Good', 'Fair', 'Bad', 'Needs Replaced']} />
      <YN label="Offsets needed" {...f('offsetsNeeded')} unsure />
      {o.offsetsNeeded === true && <Dim label="Depth to clear for offset" {...f('offsetDepth')} />}
      <YN label="Concrete curbs" {...f('curbs')} />
      {o.curbs && <div className="field"><span className="field-label">Curbs where</span><div className="row gap"><Check label="Interior" {...f('curbInt')} /><Check label="Exterior" {...f('curbExt')} /></div></div>}
      {o.curbs && o.curbInt && <Dim label="Curb height interior" {...f('curbHeightInt')} />}
      {o.curbs && o.curbExt && <Dim label="Curb height exterior" {...f('curbHeightExt')} />}
      <YN label="Goal posts / bollards" {...f('bollards')} />
      {o.bollards && <>
        <div className="field"><span className="field-label">Bollards where</span><div className="row gap"><Check label="Interior" {...f('bollardInt')} /><Check label="Exterior" {...f('bollardExt')} /></div></div>
        <Choice label="Mounting" {...f('bollardMount')} options={['Core Drilled', 'Bolt Down']} />
        <Dim label="Wall to centre of bollard" {...f('bollardDistance')} />
      </>}
      <Text label="Floor drain locations" {...f('floorDrains')} placeholder="blank if none" />
      <Text label="Notes (go in the Door Info Sheet notes box)" {...f('notes')} multiline wide />
    </div>
  );
}

function LineupFields({ l, up }) {
  const f = k => ({ value: l[k], onChange: v => up({ [k]: v }) });
  const m = lineupMath(l);
  const upSeg = (s, patch) => up({ segments: l.segments.map(x => (x.id === s.id ? { ...x, ...patch } : x)) });
  const move = (i, d) => { const a = [...l.segments]; const [s] = a.splice(i, 1); a.splice(i + d, 0, s); up({ segments: a }); };
  const addSeg = kind => {
    const last = [...l.segments].reverse().find(s => s.kind === kind);
    up({ segments: [...l.segments, { ...newSegment(kind), width: last ? { ...last.width } : { v: null, raw: '' } }] });
  };
  let run = 0;
  return (
    <div className="stack">
      <div className="grid">
        <Text label="Name" {...f('name')} placeholder="Section 1" />
        <Text label="Section layout" {...f('layout')} placeholder="4-3-3" />
        <Dim label="Rough opening width" {...f('roWidth')} />
        <Dim label="Rough opening height" {...f('roHeight')} />
        <Dim label="Frame flange overlap, each side" {...f('overlap')} placeholder="0 if none" />
        <Dim label="Frame height" {...f('frameHeight')} />
        <Text label="Manufacturer" {...f('manufacturer')} />
        <Text label="Model / serial #" {...f('modelSerial')} />
      </div>
      <div>
        <div className="field-label">Pieces, left to right (as seen from the sales floor)</div>
        <table className="segs">
          <tbody>
            {l.segments.map((s, i) => { run += s.width?.v || 0; return (
              <tr key={s.id}>
                <td className="muted">{i + 1}</td>
                <td><select className="kind" value={s.kind} onChange={e => upSeg(s, { kind: e.target.value })}>{SEGMENT_KINDS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></td>
                <td><SegDim value={s.width} onChange={v => upSeg(s, { width: v })} /></td>
                <td>{s.kind === 'door' && <select className="hinge" value={s.hinge} onChange={e => upSeg(s, { hinge: e.target.value })}><option value="">–</option><option>L</option><option>R</option></select>}</td>
                <td className="muted small run">{formatDim(run)}</td>
                <td className="nowrap">
                  <button className="ghost xs" disabled={!i} onClick={() => move(i, -1)}>↑</button>
                  <button className="ghost xs danger" onClick={() => up({ segments: l.segments.filter(x => x.id !== s.id) })}>×</button>
                </td>
              </tr>
            ); })}
          </tbody>
        </table>
        <div className="row gap wrap">{SEGMENT_KINDS.map(([k, t]) => <button key={k} className="xs" onClick={() => addSeg(k)}>+ {t}</button>)}</div>
      </div>
      <div className={`sumline ${m.expected == null || m.missing ? '' : m.diff === 0 ? 'ok' : 'bad'}`}>
        {m.doors} doors · pieces total <b>{formatDim(m.total)}</b>
        {m.expected != null && <> · opening + 2 × overlap = <b>{formatDim(m.expected)}</b>
          {!m.missing && (m.diff === 0 ? ' ✓ adds up' : ` ✗ ${m.diff > 0 ? 'over' : 'short'} by ${formatDim(Math.abs(m.diff))}`)}</>}
        {m.missing ? ` · ${m.missing} piece(s) need a width` : ''}
      </div>
      <Text label="Notes" {...f('notes')} multiline wide />
    </div>
  );
}

function SegDim({ value, onChange }) {
  return <div className="segdim"><Dim label="" value={value} onChange={onChange} placeholder="width" /></div>;
}

export function Issues({ list }) {
  if (!list.length) return null;
  return (
    <ul className="issues">
      {list.map(i => <li key={i.id} className={i.level}>{i.msg}</li>)}
    </ul>
  );
}
