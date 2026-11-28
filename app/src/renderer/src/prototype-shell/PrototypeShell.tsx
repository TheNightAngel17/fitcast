// PROTOTYPE — throwaway. Question (issue "Prototype the FitToolbox shell and workspace"):
// does a persistent sidebar hold up vs top tabs vs launcher home? Where do loaded rides live,
// how does a module pick its ride(s), and what does unloading do?
// Three variants of the shell, switch with ?prototype=shell&variant=A|B|C or the bottom bar / arrow keys.
// All data is fake; nothing touches IPC.
import React, { useEffect, useState } from 'react';

type Ride = { id: string; file: string; name: string; date: string; mins: number };
type ModKey = 'fitcast' | 'fitoverlay' | 'fitanalysis' | 'fitcompare' | 'fitcombine';
const MODULES: { key: ModKey; label: string; need: number; ordered?: boolean; blurb: string }[] = [
  { key: 'fitcast', label: 'FitCast', need: 1, blurb: 'Replay over ANT+' },
  { key: 'fitoverlay', label: 'FitOverlay', need: 1, blurb: 'Render overlay video' },
  { key: 'fitanalysis', label: 'FitAnalysis', need: 1, blurb: 'Stats & charts' },
  { key: 'fitcompare', label: 'FitCompare', need: 2, blurb: 'Two rides side by side' },
  { key: 'fitcombine', label: 'FitCombine', need: 2, ordered: true, blurb: 'Merge into one ride' }
];
const POOL: Omit<Ride, 'id'>[] = [
  { file: '2026-09-06_zwift_watopia_race.fit', name: 'Watopia race', date: 'Sep 6', mins: 62 },
  { file: 'Morning_Ride.fit', name: 'Morning Ride', date: 'Sep 3', mins: 94 },
  { file: 'xert_vo2_4x8.fit', name: 'Xert VO2 4x8', date: 'Aug 29', mins: 71 },
  { file: 'gran_fondo_part1.fit', name: 'Gran fondo (part 1)', date: 'Aug 17', mins: 120 },
  { file: 'gran_fondo_part2.fit', name: 'Gran fondo (part 2)', date: 'Aug 17', mins: 118 },
  { file: 'long_4h.fit', name: 'Long 4h', date: 'Aug 2', mins: 248 }
];
const fmt = (m: number) => `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;

type WS = {
  rides: Ride[];
  slots: Record<ModKey, string[]>;
  load: () => void;
  unload: (id: string) => void;
  setSlots: (m: ModKey, ids: string[]) => void;
  notice: string;
};

function useWorkspace(): WS {
  const [rides, setRides] = useState<Ride[]>([
    { ...POOL[0], id: 'r0' },
    { ...POOL[1], id: 'r1' }
  ]);
  const [n, setN] = useState(2);
  const [slots, setSlotsState] = useState<Record<ModKey, string[]>>({
    fitcast: [], fitoverlay: [], fitanalysis: [], fitcompare: [], fitcombine: []
  });
  const [notice, setNotice] = useState('');
  const load = () => {
    const p = POOL[n % POOL.length];
    setRides((r) => [...r, { ...p, id: 'r' + n }]);
    setN(n + 1);
  };
  const unload = (id: string) => {
    const r = rides.find((x) => x.id === id);
    const hit = (Object.keys(slots) as ModKey[]).filter((k) => slots[k].includes(id));
    setRides((rs) => rs.filter((x) => x.id !== id));
    setSlotsState((s) => {
      const o = { ...s };
      (Object.keys(o) as ModKey[]).forEach((k) => (o[k] = o[k].filter((x) => x !== id)));
      return o;
    });
    setNotice(
      hit.length
        ? `Unloaded "${r?.name}" — ${hit.join(', ')} lost it and now need a ride again.`
        : `Unloaded "${r?.name}".`
    );
  };
  const setSlots = (m: ModKey, ids: string[]) => setSlotsState((s) => ({ ...s, [m]: ids }));
  return { rides, slots, load, unload, setSlots, notice };
}

const css = `
.ps *{box-sizing:border-box}
.ps{font:13px system-ui,sans-serif;color:#e6e6e6;background:#16181d;height:100vh;display:flex;flex-direction:column;overflow:hidden}
.ps button{font:inherit;color:inherit;background:#2a2e37;border:1px solid #3b4050;border-radius:5px;padding:4px 9px;cursor:pointer}
.ps button:hover{background:#343947}.ps button.on{background:#2f5fd0;border-color:#4a7bf0}
.ps select{font:inherit;background:#2a2e37;color:inherit;border:1px solid #3b4050;border-radius:5px;padding:4px}
.ps h2{margin:0 0 6px;font-size:16px}.ps .dim{color:#8b93a5}.ps .row{display:flex;align-items:center;gap:8px}
.ps .ride{display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid #2c303b;border-radius:6px;margin-bottom:5px;background:#1d2027}
.ps .ride.sel{border-color:#4a7bf0;background:#1d2a4a}.ps .ride .x{margin-left:auto}
.ps .badge{background:#4a7bf0;color:#fff;border-radius:9px;padding:0 6px;font-size:11px}
.ps .notice{background:#4a3a14;color:#f1d58a;padding:6px 10px;font-size:12px}
.ps .pane{flex:1;padding:18px;overflow:auto}.ps .card{border:1px dashed #3b4050;border-radius:8px;padding:16px;margin-top:10px}
.ps .warn{color:#f1a65a}.ps .tile{border:1px solid #3b4050;border-radius:10px;padding:14px;background:#1d2027;width:220px}
.ps .bar{position:fixed;bottom:12px;left:50%;transform:translateX(-50%);background:#fff;color:#111;border-radius:20px;padding:5px 14px;display:flex;gap:12px;align-items:center;box-shadow:0 4px 18px #0008;z-index:9}
.ps .bar button{background:#eee;color:#111;border-color:#ccc}
`;

function ModuleBody({ m, ws, picker }: { m: ModKey; ws: WS; picker: 'inside' | 'external' }) {
  const mod = MODULES.find((x) => x.key === m)!;
  const ids = ws.slots[m];
  const chosen = ids.map((id) => ws.rides.find((r) => r.id === id)).filter(Boolean) as Ride[];
  const empty = ws.rides.length === 0;
  return (
    <div>
      <h2>{mod.label}</h2>
      <div className="dim">
        {mod.blurb} · needs {mod.need} ride{mod.need > 1 ? 's' : ''}
        {mod.ordered ? ' (ordered)' : ''}
      </div>
      {picker === 'inside' && (
        <div className="card">
          {Array.from({ length: mod.need }).map((_, i) => (
            <div className="row" key={i} style={{ marginBottom: 6 }}>
              <span style={{ width: 70 }}>{mod.ordered ? `Part ${i + 1}` : mod.need > 1 ? (i ? 'Ride B' : 'Ride A') : 'Ride'}</span>
              <select
                value={ids[i] ?? ''}
                onChange={(e) => {
                  const next = [...ids];
                  next[i] = e.target.value;
                  ws.setSlots(m, next.filter(Boolean));
                }}
              >
                <option value="">— choose a loaded ride —</option>
                {ws.rides.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} · {r.date} · {fmt(r.mins)}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      )}
      <div className="card">
        {empty ? (
          <span className="warn">No rides loaded. Drop a .fit file.</span>
        ) : chosen.length < mod.need ? (
          <span className="warn">
            {picker === 'external'
              ? `Click ${mod.need - chosen.length} more ride(s) in the workspace to point ${mod.label} at.`
              : `Pick ${mod.need - chosen.length} more ride(s) above.`}
          </span>
        ) : (
          <span>
            ✔ {mod.label} working on: {chosen.map((c, i) => `${mod.ordered ? i + 1 + '. ' : ''}${c.name}`).join(' → ')}
            <div className="dim">(stub — module UI goes here)</div>
          </span>
        )}
      </div>
    </div>
  );
}

function RideRow({ r, ws, mod, clickable }: { r: Ride; ws: WS; mod?: ModKey; clickable?: boolean }) {
  const ids = mod ? ws.slots[mod] : [];
  const idx = ids.indexOf(r.id);
  const need = mod ? MODULES.find((x) => x.key === mod)!.need : 0;
  const click = () => {
    if (!mod || !clickable) return;
    if (idx >= 0) return ws.setSlots(mod, ids.filter((x) => x !== r.id));
    ws.setSlots(mod, need === 1 ? [r.id] : [...ids, r.id].slice(-need));
  };
  return (
    <div className={'ride' + (idx >= 0 ? ' sel' : '')} onClick={click} style={{ cursor: clickable ? 'pointer' : 'default' }}>
      {idx >= 0 && <span className="badge">{need > 1 ? idx + 1 : '●'}</span>}
      <div>
        <div>{r.name}</div>
        <div className="dim" style={{ fontSize: 11 }}>
          {r.file} · {r.date} · {fmt(r.mins)}
        </div>
      </div>
      <button
        className="x"
        title="Unload"
        onClick={(e) => {
          e.stopPropagation();
          ws.unload(r.id);
        }}
      >
        ✕
      </button>
    </div>
  );
}

// ---------------- A: persistent sidebar, workspace under it, selection in workspace ----------------
function VariantA({ ws }: { ws: WS }) {
  const [m, setM] = useState<ModKey>('fitcast');
  return (
    <div className="ps">
      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
        <div style={{ width: 270, borderRight: '1px solid #2c303b', padding: 10, overflow: 'auto' }}>
          <h2>FitToolbox</h2>
          {MODULES.map((x) => (
            <button key={x.key} className={m === x.key ? 'on' : ''} style={{ display: 'block', width: '100%', textAlign: 'left', marginBottom: 4 }} onClick={() => setM(x.key)}>
              {x.label}
              {ws.slots[x.key].length >= x.need && <span style={{ float: 'right' }}>✔</span>}
            </button>
          ))}
          <hr style={{ borderColor: '#2c303b', margin: '12px 0' }} />
          <div className="row" style={{ marginBottom: 6 }}>
            <b>Workspace</b>
            <button style={{ marginLeft: 'auto' }} onClick={ws.load}>+ Load .fit</button>
          </div>
          <div className="dim" style={{ marginBottom: 6, fontSize: 11 }}>Click rides to point {MODULES.find((x) => x.key === m)!.label} at them.</div>
          {ws.rides.map((r) => <RideRow key={r.id} r={r} ws={ws} mod={m} clickable />)}
        </div>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          {ws.notice && <div className="notice">{ws.notice}</div>}
          <div className="pane"><ModuleBody m={m} ws={ws} picker="external" /></div>
        </div>
      </div>
    </div>
  );
}

// ---------------- B: top tabs, workspace as bottom tray, picker inside module ----------------
function VariantB({ ws }: { ws: WS }) {
  const [m, setM] = useState<ModKey>('fitcast');
  return (
    <div className="ps">
      <div className="row" style={{ padding: '8px 10px', borderBottom: '1px solid #2c303b' }}>
        <b style={{ marginRight: 10 }}>FitToolbox</b>
        {MODULES.map((x) => (
          <button key={x.key} className={m === x.key ? 'on' : ''} onClick={() => setM(x.key)}>{x.label}</button>
        ))}
      </div>
      {ws.notice && <div className="notice">{ws.notice}</div>}
      <div className="pane"><ModuleBody m={m} ws={ws} picker="inside" /></div>
      <div style={{ borderTop: '1px solid #2c303b', padding: 10, maxHeight: 190, overflow: 'auto' }}>
        <div className="row" style={{ marginBottom: 6 }}>
          <b>Loaded rides ({ws.rides.length})</b>
          <button onClick={ws.load}>+ Load .fit</button>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {ws.rides.map((r) => <div key={r.id} style={{ width: 300 }}><RideRow r={r} ws={ws} /></div>)}
        </div>
      </div>
    </div>
  );
}

// ---------------- C: launcher home; choose rides then launch; module has back arrow ----------------
function VariantC({ ws }: { ws: WS }) {
  const [open, setOpen] = useState<ModKey | null>(null);
  const [staging, setStaging] = useState<Record<string, string[]>>({});
  // module open but lost a ride (unloaded) -> bounce home
  useEffect(() => {
    if (open && ws.slots[open].length < MODULES.find((x) => x.key === open)!.need) setOpen(null);
  }, [ws.slots, open]);
  if (open)
    return (
      <div className="ps">
        <div className="row" style={{ padding: '8px 10px', borderBottom: '1px solid #2c303b' }}>
          <button onClick={() => setOpen(null)}>← Toolbox</button>
          <b>{MODULES.find((x) => x.key === open)!.label}</b>
        </div>
        <div className="pane"><ModuleBody m={open} ws={ws} picker="external" /></div>
      </div>
    );
  return (
    <div className="ps">
      {ws.notice && <div className="notice">{ws.notice}</div>}
      <div className="pane">
        <h2>FitToolbox</h2>
        <div className="row" style={{ marginBottom: 8 }}>
          <b>Workspace</b><button onClick={ws.load}>+ Load .fit</button>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>
          {ws.rides.map((r) => <div key={r.id} style={{ width: 300 }}><RideRow r={r} ws={ws} /></div>)}
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          {MODULES.map((x) => {
            const st = staging[x.key] ?? [];
            const slot = (i: number) => (
              <select key={i} value={st[i] ?? ''} onChange={(e) => { const n = [...st]; n[i] = e.target.value; setStaging({ ...staging, [x.key]: n }); }} style={{ display: 'block', marginBottom: 4, width: '100%' }}>
                <option value="">{x.ordered ? `Part ${i + 1}` : x.need > 1 ? `Ride ${i ? 'B' : 'A'}` : 'Ride'}…</option>
                {ws.rides.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            );
            const ready = Array.from({ length: x.need }).every((_, i) => st[i]);
            return (
              <div className="tile" key={x.key}>
                <h2>{x.label}</h2>
                <div className="dim" style={{ marginBottom: 8 }}>{x.blurb}</div>
                {Array.from({ length: x.need }).map((_, i) => slot(i))}
                <button disabled={!ready} onClick={() => { ws.setSlots(x.key, st.filter(Boolean)); setOpen(x.key); }}>Open ▸</button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const VARIANTS: Record<string, { name: string; C: React.FC<{ ws: WS }> }> = {
  A: { name: 'Sidebar + workspace, pick in workspace', C: VariantA },
  B: { name: 'Top tabs + tray, pick inside module', C: VariantB },
  C: { name: 'Launcher home, pick on tile', C: VariantC }
};

export default function PrototypeShell(): JSX.Element {
  const ws = useWorkspace();
  const [v, setV] = useState(new URLSearchParams(location.search).get('variant') ?? 'A');
  const keys = Object.keys(VARIANTS);
  const go = (d: number) => {
    const k = keys[(keys.indexOf(v) + d + keys.length) % keys.length];
    setV(k);
    const u = new URL(location.href);
    u.searchParams.set('variant', k);
    history.replaceState(null, '', u);
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (/INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable) return;
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key === 'ArrowRight') go(1);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });
  const V = VARIANTS[v] ?? VARIANTS.A;
  return (
    <>
      <style>{css}</style>
      <V.C ws={ws} />
      <div className="ps bar" style={{ height: 'auto', display: 'flex', flexDirection: 'row', overflow: 'visible', background: '#fff' }}>
        <button onClick={() => go(-1)}>←</button>
        <b>{v} ({V.name})</b>
        <button onClick={() => go(1)}>→</button>
      </div>
    </>
  );
}
