
import { useState, useEffect, useRef } from "react";
import { LineChart, Line, AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from "recharts";

// ── FAKE DATA GENERATORS ────────────────────────────────────────────────────
const EVENT_TYPES = [
  { type: "PRIVILEGE_ESCALATION", sev: "CRITICAL", icon: "⚡" },
  { type: "PTRACE_INJECT",        sev: "HIGH",     icon: "🔗" },
  { type: "PROCESS_VM_WRITE",     sev: "HIGH",     icon: "💉" },
  { type: "CONTAINER_ESCAPE",     sev: "CRITICAL", icon: "🚨" },
  { type: "CAP_ELEVATION",        sev: "HIGH",     icon: "🔺" },
  { type: "LD_PRELOAD_INJECT",    sev: "HIGH",     icon: "📎" },
  { type: "ROOT_EXECVE",          sev: "INFO",     icon: "▶" },
  { type: "FORK_ACTIVITY",        sev: "LOW",      icon: "🌿" },
];
const PROCESSES = ["bash","python3","sudo","nc","gdb","strace","curl","wget","sh","perl"];
const HOSTS = ["node-alpha","node-beta","node-gamma","k8s-worker-1","k8s-worker-2"];

let _id = 1;
const makeAlert = () => {
  const ev = EVENT_TYPES[Math.floor(Math.random() * EVENT_TYPES.length)];
  const ts = new Date();
  return {
    id: _id++,
    timestamp: ts.toISOString(),
    timeStr: ts.toTimeString().slice(0,8),
    event_type: ev.type,
    severity: ev.sev,
    icon: ev.icon,
    pid: Math.floor(Math.random() * 60000) + 1000,
    uid: ev.sev === "CRITICAL" ? 0 : Math.floor(Math.random() * 1000) + 1,
    comm: PROCESSES[Math.floor(Math.random() * PROCESSES.length)],
    hostname: HOSTS[Math.floor(Math.random() * HOSTS.length)],
    detail: ev.type === "PRIVILEGE_ESCALATION" ? `UID ${Math.floor(Math.random()*1000)+1} → 0 transition detected`
          : ev.type === "PTRACE_INJECT"        ? `ptrace_attach across UID boundary`
          : ev.type === "PROCESS_VM_WRITE"     ? `Cross-process memory write to pid ${Math.floor(Math.random()*5000)+100}`
          : ev.type === "CONTAINER_ESCAPE"     ? `Namespace crossing + CAP_SYS_ADMIN abuse`
          : `${ev.type.toLowerCase().replace(/_/g,' ')} detected`,
    acked: false,
  };
};

const SEV_CONFIG = {
  CRITICAL: { color: "#ff4458", bg: "rgba(255,68,88,0.12)", border: "rgba(255,68,88,0.3)", dot: "#ff4458" },
  HIGH:     { color: "#ffaa00", bg: "rgba(255,170,0,0.10)", border: "rgba(255,170,0,0.3)", dot: "#ffaa00" },
  LOW:      { color: "#4da6ff", bg: "rgba(77,166,255,0.10)", border: "rgba(77,166,255,0.3)", dot: "#4da6ff" },
  INFO:     { color: "#4dffb4", bg: "rgba(77,255,180,0.08)", border: "rgba(77,255,180,0.2)", dot: "#4dffb4" },
};

const SEV_SCORE = { CRITICAL: 10, HIGH: 5, LOW: 2, INFO: 1 };

// Initial seed
const SEED_ALERTS = Array.from({ length: 40 }, makeAlert);

// Timeline data (last 12 hours)
const makeTimeline = (alerts) => {
  const buckets = {};
  for (let i = 11; i >= 0; i--) {
    const h = new Date(); h.setHours(h.getHours() - i, 0, 0, 0);
    buckets[h.getHours().toString().padStart(2,'0') + ":00"] = { time: h.getHours().toString().padStart(2,'0')+":00", total: 0, critical: 0, high: 0 };
  }
  alerts.forEach(a => {
    const h = new Date(a.timestamp).getHours().toString().padStart(2,'0') + ":00";
    if (buckets[h]) {
      buckets[h].total++;
      if (a.severity === "CRITICAL") buckets[h].critical++;
      if (a.severity === "HIGH") buckets[h].high++;
    }
  });
  return Object.values(buckets);
};

// ── COMPONENTS ───────────────────────────────────────────────────────────────

const SevBadge = ({ sev, small }) => {
  const c = SEV_CONFIG[sev] || SEV_CONFIG.INFO;
  return (
    <span style={{
      background: c.bg, border: `1px solid ${c.border}`, color: c.color,
      padding: small ? "2px 7px" : "3px 10px",
      borderRadius: 4, fontSize: small ? 10 : 11, fontWeight: 700,
      letterSpacing: "0.06em", fontFamily: "'JetBrains Mono', monospace",
      textTransform: "uppercase", whiteSpace: "nowrap",
    }}>{sev}</span>
  );
};

const StatCard = ({ label, value, sub, color, glyph }) => (
  <div style={{
    background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)",
    borderRadius: 12, padding: "20px 24px", flex: 1, minWidth: 140,
    position: "relative", overflow: "hidden",
  }}>
    <div style={{
      position: "absolute", top: 12, right: 16, fontSize: 32, opacity: 0.1,
      fontFamily: "monospace", color,
    }}>{glyph}</div>
    <div style={{ color: "#8892a4", fontSize: 11, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 8, fontWeight: 600 }}>{label}</div>
    <div style={{ color, fontSize: 38, fontWeight: 800, fontFamily: "'JetBrains Mono', monospace", lineHeight: 1 }}>{value}</div>
    {sub && <div style={{ color: "#4a5568", fontSize: 11, marginTop: 6 }}>{sub}</div>}
  </div>
);

const CustomTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div style={{ background: "#0f1724", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8, padding: "10px 14px", fontSize: 12, color: "#e2e8f0" }}>
      <div style={{ color: "#8892a4", marginBottom: 4, fontFamily: "monospace" }}>{label}</div>
      {payload.map((p, i) => (
        <div key={i} style={{ color: p.color, fontFamily: "monospace" }}>{p.name}: {p.value}</div>
      ))}
    </div>
  );
};

const PulsingDot = ({ color }) => {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const t = setInterval(() => setScale(s => s === 1 ? 1.5 : 1), 900);
    return () => clearInterval(t);
  }, []);
  return (
    <div style={{
      width: 8, height: 8, borderRadius: "50%", background: color,
      transform: `scale(${scale})`, transition: "transform 0.4s ease",
      boxShadow: `0 0 6px ${color}`,
    }}/>
  );
};

// ── MAIN APP ─────────────────────────────────────────────────────────────────
export default function SOCDashboard() {
  const [alerts, setAlerts]     = useState(SEED_ALERTS);
  const [view, setView]         = useState("dashboard");
  const [filter, setFilter]     = useState("");
  const [sevFilter, setSevFilter] = useState("ALL");
  const [ackMap, setAckMap]     = useState({});
  const [flash, setFlash]       = useState(null);
  const [count, setCount]       = useState(0);
  const feedRef = useRef(null);

  // Live alert injection
  useEffect(() => {
    const interval = setInterval(() => {
      const a = makeAlert();
      setAlerts(prev => [a, ...prev].slice(0, 500));
      setCount(c => c + 1);
      if (a.severity === "CRITICAL") {
        setFlash(a);
        setTimeout(() => setFlash(null), 3000);
      }
    }, 2200 + Math.random() * 1800);
    return () => clearInterval(interval);
  }, []);

  const timeline = makeTimeline(alerts);

  const counts = alerts.reduce((acc, a) => {
    acc[a.severity] = (acc[a.severity] || 0) + 1; return acc;
  }, {});

  const hostScores = HOSTS.reduce((acc, h) => {
    acc[h] = alerts.filter(a => a.hostname === h)
                   .reduce((s, a) => s + (SEV_SCORE[a.severity] || 1), 0);
    return acc;
  }, {});
  const maxScore = Math.max(...Object.values(hostScores), 1);

  const byType = EVENT_TYPES.reduce((acc, ev) => {
    acc[ev.type] = alerts.filter(a => a.event_type === ev.type).length;
    return acc;
  }, {});

  const filteredAlerts = alerts.filter(a => {
    const matchSev  = sevFilter === "ALL" || a.severity === sevFilter;
    const matchText = !filter || a.event_type.toLowerCase().includes(filter.toLowerCase())
                              || a.comm.toLowerCase().includes(filter.toLowerCase())
                              || a.hostname.toLowerCase().includes(filter.toLowerCase());
    return matchSev && matchText;
  });

  const ackAlert = (id) => setAckMap(m => ({ ...m, [id]: true }));

  const pieData = ["CRITICAL","HIGH","LOW","INFO"].map(s => ({
    name: s, value: counts[s] || 0, color: SEV_CONFIG[s].color,
  })).filter(d => d.value > 0);

  const barData = Object.entries(byType)
    .sort((a, b) => b[1] - a[1]).slice(0, 6)
    .map(([k, v]) => ({ name: k.replace(/_/g,' ').slice(0,14), count: v }));

  const exportCSV = () => {
    const rows = [["id","timestamp","event_type","severity","pid","uid","comm","hostname","detail"]];
    filteredAlerts.forEach(a => rows.push([a.id,a.timestamp,a.event_type,a.severity,a.pid,a.uid,a.comm,a.hostname,a.detail]));
    const csv = rows.map(r => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a"); link.href = url; link.download = "alerts.csv"; link.click();
  };

  const NAV = [
    { id: "dashboard", label: "Dashboard",    icon: "◈" },
    { id: "alerts",    label: "Alert Feed",   icon: "⚠" },
    { id: "hosts",     label: "Host Risk",    icon: "⬡" },
    { id: "analysis",  label: "Analysis",     icon: "◉" },
  ];

  return (
    <div style={{
      minHeight: "100vh", background: "#080d16",
      color: "#e2e8f0", fontFamily: "'Inter', 'Segoe UI', sans-serif",
      display: "flex", fontSize: 13,
    }}>
      {/* ── FLASH CRITICAL ALERT ── */}
      {flash && (
        <div style={{
          position: "fixed", top: 20, right: 20, zIndex: 9999,
          background: "rgba(255,68,88,0.95)", color: "#fff",
          borderRadius: 10, padding: "14px 20px", maxWidth: 320,
          boxShadow: "0 0 40px rgba(255,68,88,0.6)",
          border: "1px solid rgba(255,150,150,0.4)",
          animation: "slideIn 0.3s ease",
        }}>
          <div style={{ fontWeight: 700, fontSize: 12, letterSpacing: "0.1em", marginBottom: 4 }}>⚡ CRITICAL ALERT</div>
          <div style={{ fontWeight: 600, fontSize: 13 }}>{flash.event_type.replace(/_/g,' ')}</div>
          <div style={{ opacity: 0.85, fontSize: 11, marginTop: 3 }}>{flash.comm} · pid {flash.pid} · {flash.hostname}</div>
        </div>
      )}

      {/* ── SIDEBAR ── */}
      <div style={{
        width: 220, background: "#06090f",
        borderRight: "1px solid rgba(255,255,255,0.05)",
        display: "flex", flexDirection: "column", flexShrink: 0,
      }}>
        {/* Logo */}
        <div style={{ padding: "24px 20px 16px", borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{
              width: 36, height: 36, borderRadius: 8,
              background: "linear-gradient(135deg, #ff4458, #ff6b35)",
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: 18, boxShadow: "0 0 20px rgba(255,68,88,0.4)",
            }}>🛡</div>
            <div>
              <div style={{ fontWeight: 800, fontSize: 14, letterSpacing: "-0.01em" }}>SecMonitor</div>
              <div style={{ color: "#4a5568", fontSize: 10, letterSpacing: "0.08em" }}>SOC PLATFORM</div>
            </div>
          </div>
        </div>

        {/* Nav */}
        <nav style={{ padding: "12px 10px", flex: 1 }}>
          {NAV.map(n => (
            <button key={n.id} onClick={() => setView(n.id)} style={{
              width: "100%", display: "flex", alignItems: "center", gap: 10,
              padding: "9px 12px", borderRadius: 7, marginBottom: 2,
              background: view === n.id ? "rgba(255,255,255,0.07)" : "transparent",
              border: view === n.id ? "1px solid rgba(255,255,255,0.1)" : "1px solid transparent",
              color: view === n.id ? "#e2e8f0" : "#6b7280",
              cursor: "pointer", fontSize: 13, fontWeight: view === n.id ? 600 : 400,
              transition: "all 0.15s",
            }}>
              <span style={{ fontSize: 15, width: 18 }}>{n.icon}</span>
              {n.label}
              {n.id === "alerts" && (
                <span style={{
                  marginLeft: "auto", background: "#ff4458", color: "#fff",
                  borderRadius: 10, padding: "1px 6px", fontSize: 10, fontWeight: 700,
                }}>{Math.min(alerts.length, 999)}</span>
              )}
            </button>
          ))}
        </nav>

        {/* Live indicator */}
        <div style={{ padding: "12px 16px", borderTop: "1px solid rgba(255,255,255,0.05)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
            <PulsingDot color="#4dffb4" />
            <span style={{ color: "#4dffb4", fontSize: 11, fontWeight: 600, letterSpacing: "0.1em" }}>LIVE MONITORING</span>
          </div>
          <div style={{ color: "#4a5568", fontSize: 10, fontFamily: "monospace" }}>
            {count} events received
          </div>
          <div style={{ color: "#4a5568", fontSize: 10, fontFamily: "monospace", marginTop: 2 }}>
            User: admin · role: ADMIN
          </div>
        </div>
      </div>

      {/* ── MAIN ── */}
      <div style={{ flex: 1, overflow: "auto", display: "flex", flexDirection: "column" }}>

        {/* Topbar */}
        <div style={{
          padding: "16px 28px", borderBottom: "1px solid rgba(255,255,255,0.05)",
          display: "flex", alignItems: "center", justifyContent: "space-between",
          background: "rgba(6,9,15,0.8)", backdropFilter: "blur(10px)",
          position: "sticky", top: 0, zIndex: 10,
        }}>
          <div style={{ fontWeight: 700, fontSize: 18, letterSpacing: "-0.02em" }}>
            {view === "dashboard" ? "Security Overview"
           : view === "alerts"   ? "Alert Feed"
           : view === "hosts"    ? "Host Risk Matrix"
           :                       "Threat Analysis"}
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <div style={{
              background: "rgba(255,68,88,0.12)", border: "1px solid rgba(255,68,88,0.25)",
              color: "#ff4458", borderRadius: 6, padding: "5px 12px", fontSize: 11,
              fontWeight: 600, letterSpacing: "0.08em",
              display: "flex", alignItems: "center", gap: 6,
            }}>
              <PulsingDot color="#ff4458" />
              {counts.CRITICAL || 0} CRITICAL
            </div>
            <div style={{
              background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)",
              color: "#8892a4", borderRadius: 6, padding: "5px 12px", fontSize: 11,
            }}>
              {new Date().toLocaleTimeString()}
            </div>
          </div>
        </div>

        {/* CONTENT */}
        <div style={{ flex: 1, padding: "24px 28px", overflowY: "auto" }}>

          {/* ── DASHBOARD VIEW ── */}
          {view === "dashboard" && (<>
            {/* Stat cards */}
            <div style={{ display: "flex", gap: 16, marginBottom: 24, flexWrap: "wrap" }}>
              <StatCard label="Total Alerts" value={alerts.length} sub="all time" color="#e2e8f0" glyph="▣" />
              <StatCard label="Critical"     value={counts.CRITICAL||0} sub="immediate action" color="#ff4458" glyph="⚡" />
              <StatCard label="High"         value={counts.HIGH||0} sub="investigate soon" color="#ffaa00" glyph="▲" />
              <StatCard label="Unacked"      value={Object.keys(ackMap).length < alerts.length ? alerts.length - Object.keys(ackMap).length : 0} sub="pending review" color="#4da6ff" glyph="◎" />
            </div>

            {/* Charts row */}
            <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 16, marginBottom: 20 }}>
              {/* Timeline */}
              <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)", borderRadius: 12, padding: 20 }}>
                <div style={{ fontWeight: 600, marginBottom: 16, display: "flex", justifyContent: "space-between" }}>
                  <span>Alert Timeline</span>
                  <span style={{ color: "#4a5568", fontSize: 11, fontFamily: "monospace" }}>last 12h</span>
                </div>
                <ResponsiveContainer width="100%" height={160}>
                  <AreaChart data={timeline}>
                    <defs>
                      <linearGradient id="gc" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#ff4458" stopOpacity={0.3}/>
                        <stop offset="95%" stopColor="#ff4458" stopOpacity={0}/>
                      </linearGradient>
                      <linearGradient id="gh" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#ffaa00" stopOpacity={0.2}/>
                        <stop offset="95%" stopColor="#ffaa00" stopOpacity={0}/>
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="time" tick={{ fill: "#4a5568", fontSize: 10 }} axisLine={false} tickLine={false}/>
                    <YAxis tick={{ fill: "#4a5568", fontSize: 10 }} axisLine={false} tickLine={false}/>
                    <Tooltip content={<CustomTooltip />}/>
                    <Area type="monotone" dataKey="critical" stroke="#ff4458" fill="url(#gc)" strokeWidth={2} name="Critical"/>
                    <Area type="monotone" dataKey="high"     stroke="#ffaa00" fill="url(#gh)" strokeWidth={2} name="High"/>
                  </AreaChart>
                </ResponsiveContainer>
              </div>

              {/* Donut */}
              <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)", borderRadius: 12, padding: 20 }}>
                <div style={{ fontWeight: 600, marginBottom: 12 }}>By Severity</div>
                <ResponsiveContainer width="100%" height={160}>
                  <PieChart>
                    <Pie data={pieData} cx="50%" cy="50%" innerRadius={45} outerRadius={70} paddingAngle={3} dataKey="value">
                      {pieData.map((entry, i) => <Cell key={i} fill={entry.color} />)}
                    </Pie>
                    <Tooltip content={<CustomTooltip />}/>
                  </PieChart>
                </ResponsiveContainer>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "center" }}>
                  {pieData.map(d => (
                    <div key={d.name} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10, color: "#8892a4" }}>
                      <div style={{ width: 8, height: 8, borderRadius: 2, background: d.color }}/>
                      {d.name} ({d.value})
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Recent feed */}
            <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)", borderRadius: 12, overflow: "hidden" }}>
              <div style={{ padding: "14px 20px", borderBottom: "1px solid rgba(255,255,255,0.05)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontWeight: 600 }}>Live Feed</span>
                <button onClick={() => setView("alerts")} style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)", color: "#8892a4", borderRadius: 6, padding: "4px 12px", fontSize: 11, cursor: "pointer" }}>View All →</button>
              </div>
              {alerts.slice(0, 8).map((a, i) => (
                <div key={a.id} style={{
                  display: "flex", alignItems: "center", gap: 12,
                  padding: "10px 20px", borderBottom: "1px solid rgba(255,255,255,0.03)",
                  background: i === 0 ? "rgba(255,68,88,0.04)" : "transparent",
                  transition: "background 0.3s",
                }}>
                  <span style={{ fontSize: 16, width: 24, textAlign: "center" }}>{a.icon}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 12 }}>{a.event_type.replace(/_/g,' ')}</div>
                    <div style={{ color: "#4a5568", fontSize: 11, fontFamily: "monospace", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.detail}</div>
                  </div>
                  <SevBadge sev={a.severity} small />
                  <div style={{ color: "#4a5568", fontSize: 11, fontFamily: "monospace", width: 60, textAlign: "right" }}>{a.timeStr}</div>
                </div>
              ))}
            </div>
          </>)}

          {/* ── ALERTS VIEW ── */}
          {view === "alerts" && (<>
            <div style={{ display: "flex", gap: 12, marginBottom: 20, flexWrap: "wrap", alignItems: "center" }}>
              <input
                value={filter}
                onChange={e => setFilter(e.target.value)}
                placeholder="Search process, event type, host…"
                style={{
                  flex: 1, minWidth: 200, background: "rgba(255,255,255,0.04)",
                  border: "1px solid rgba(255,255,255,0.1)", color: "#e2e8f0",
                  borderRadius: 8, padding: "8px 14px", fontSize: 13, outline: "none",
                }}
              />
              {["ALL","CRITICAL","HIGH","LOW","INFO"].map(s => (
                <button key={s} onClick={() => setSevFilter(s)} style={{
                  padding: "7px 14px", borderRadius: 7, fontSize: 11, fontWeight: 600,
                  cursor: "pointer", letterSpacing: "0.06em",
                  background: sevFilter === s ? (SEV_CONFIG[s]?.bg || "rgba(255,255,255,0.1)") : "rgba(255,255,255,0.03)",
                  border: `1px solid ${sevFilter === s ? (SEV_CONFIG[s]?.border || "rgba(255,255,255,0.2)") : "rgba(255,255,255,0.07)"}`,
                  color: sevFilter === s ? (SEV_CONFIG[s]?.color || "#e2e8f0") : "#6b7280",
                }}>{s}</button>
              ))}
              <button onClick={exportCSV} style={{
                padding: "7px 14px", borderRadius: 7, fontSize: 11, fontWeight: 600,
                cursor: "pointer", background: "rgba(77,166,255,0.1)",
                border: "1px solid rgba(77,166,255,0.25)", color: "#4da6ff",
              }}>↓ CSV</button>
            </div>

            <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)", borderRadius: 12, overflow: "hidden" }}>
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.07)" }}>
                      {["#","Time","Event","Severity","Host","PID","UID","Process","Action"].map(h => (
                        <th key={h} style={{ padding: "10px 14px", textAlign: "left", color: "#4a5568", fontSize: 10, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", whiteSpace: "nowrap" }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAlerts.slice(0, 60).map((a, i) => (
                      <tr key={a.id} style={{
                        borderBottom: "1px solid rgba(255,255,255,0.03)",
                        opacity: ackMap[a.id] ? 0.4 : 1,
                        background: i % 2 === 0 ? "transparent" : "rgba(255,255,255,0.01)",
                      }}>
                        <td style={{ padding: "9px 14px", fontFamily: "monospace", fontSize: 11, color: "#4a5568" }}>{a.id}</td>
                        <td style={{ padding: "9px 14px", fontFamily: "monospace", fontSize: 11, color: "#6b7280", whiteSpace: "nowrap" }}>{a.timeStr}</td>
                        <td style={{ padding: "9px 14px", fontWeight: 600, fontSize: 12, whiteSpace: "nowrap" }}>
                          <span style={{ marginRight: 6 }}>{a.icon}</span>{a.event_type.replace(/_/g,' ')}
                        </td>
                        <td style={{ padding: "9px 14px" }}><SevBadge sev={a.severity} small /></td>
                        <td style={{ padding: "9px 14px", fontFamily: "monospace", fontSize: 11, color: "#8892a4" }}>{a.hostname}</td>
                        <td style={{ padding: "9px 14px", fontFamily: "monospace", fontSize: 11, color: "#4a5568" }}>{a.pid}</td>
                        <td style={{ padding: "9px 14px", fontFamily: "monospace", fontSize: 11, color: a.uid===0?"#ff4458":"#4a5568" }}>{a.uid}</td>
                        <td style={{ padding: "9px 14px", fontFamily: "monospace", fontSize: 12, color: "#a0aec0" }}>{a.comm}</td>
                        <td style={{ padding: "9px 14px" }}>
                          {!ackMap[a.id]
                            ? <button onClick={() => ackAlert(a.id)} style={{ background: "rgba(77,255,180,0.08)", border: "1px solid rgba(77,255,180,0.2)", color: "#4dffb4", borderRadius: 5, padding: "3px 10px", fontSize: 10, cursor: "pointer", fontWeight: 600 }}>ACK</button>
                            : <span style={{ color: "#4dffb4", fontSize: 10 }}>✓ Acked</span>
                          }
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ padding: "10px 16px", color: "#4a5568", fontSize: 11, borderTop: "1px solid rgba(255,255,255,0.05)", fontFamily: "monospace" }}>
                Showing {Math.min(filteredAlerts.length, 60)} of {filteredAlerts.length} alerts
              </div>
            </div>
          </>)}

          {/* ── HOST RISK VIEW ── */}
          {view === "hosts" && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 16 }}>
              {Object.entries(hostScores).sort((a,b) => b[1]-a[1]).map(([host, score]) => {
                const pct = Math.min((score / maxScore) * 100, 100);
                const color = score > maxScore * 0.7 ? "#ff4458" : score > maxScore * 0.4 ? "#ffaa00" : "#4dffb4";
                const hostAlerts = alerts.filter(a => a.hostname === host);
                return (
                  <div key={host} style={{ background: "rgba(255,255,255,0.02)", border: `1px solid ${color}22`, borderRadius: 12, padding: 20 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 15 }}>⬡ {host}</div>
                        <div style={{ color: "#4a5568", fontSize: 11, fontFamily: "monospace", marginTop: 4 }}>
                          {hostAlerts.length} total alerts
                        </div>
                      </div>
                      <div style={{ textAlign: "right" }}>
                        <div style={{ color, fontSize: 28, fontWeight: 800, fontFamily: "monospace", lineHeight: 1 }}>{score}</div>
                        <div style={{ color: "#4a5568", fontSize: 10, letterSpacing: "0.08em" }}>RISK SCORE</div>
                      </div>
                    </div>

                    {/* Risk bar */}
                    <div style={{ height: 6, background: "rgba(255,255,255,0.06)", borderRadius: 3, marginBottom: 16, overflow: "hidden" }}>
                      <div style={{ height: "100%", width: `${pct}%`, background: color, borderRadius: 3, boxShadow: `0 0 8px ${color}`, transition: "width 0.5s ease" }}/>
                    </div>

                    {/* Event breakdown */}
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {["CRITICAL","HIGH","LOW","INFO"].map(s => {
                        const n = hostAlerts.filter(a => a.severity === s).length;
                        if (!n) return null;
                        return <SevBadge key={s} sev={s} small />;
                      })}
                    </div>

                    {/* Recent event */}
                    {hostAlerts[0] && (
                      <div style={{ marginTop: 12, padding: "8px 10px", background: "rgba(255,255,255,0.02)", borderRadius: 6, fontSize: 11 }}>
                        <span style={{ color: "#4a5568" }}>Last: </span>
                        <span style={{ color: "#8892a4" }}>{hostAlerts[0].event_type.replace(/_/g,' ')}</span>
                        <span style={{ color: "#4a5568", fontFamily: "monospace", float: "right" }}>{hostAlerts[0].timeStr}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* ── ANALYSIS VIEW ── */}
          {view === "analysis" && (<>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
              {/* Top event types */}
              <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)", borderRadius: 12, padding: 20 }}>
                <div style={{ fontWeight: 600, marginBottom: 16 }}>Top Event Types</div>
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={barData} layout="vertical" barSize={12}>
                    <XAxis type="number" tick={{ fill: "#4a5568", fontSize: 10 }} axisLine={false} tickLine={false}/>
                    <YAxis type="category" dataKey="name" tick={{ fill: "#8892a4", fontSize: 10 }} axisLine={false} tickLine={false} width={110}/>
                    <Tooltip content={<CustomTooltip />}/>
                    <Bar dataKey="count" fill="#4da6ff" radius={[0,4,4,0]}>
                      {barData.map((_, i) => <Cell key={i} fill={i===0?"#ff4458":i===1?"#ffaa00":"#4da6ff"}/>)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Top processes */}
              <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)", borderRadius: 12, padding: 20 }}>
                <div style={{ fontWeight: 600, marginBottom: 16 }}>Suspicious Processes</div>
                {PROCESSES.map(p => {
                  const n = alerts.filter(a => a.comm === p).length;
                  const pct = (n / Math.max(alerts.length, 1)) * 100;
                  return (
                    <div key={p} style={{ marginBottom: 10 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 3 }}>
                        <span style={{ fontFamily: "monospace", fontSize: 12 }}>{p}</span>
                        <span style={{ color: "#4a5568", fontSize: 11, fontFamily: "monospace" }}>{n}</span>
                      </div>
                      <div style={{ height: 4, background: "rgba(255,255,255,0.05)", borderRadius: 2 }}>
                        <div style={{ height: "100%", width: `${pct}%`, background: "#4da6ff", borderRadius: 2, opacity: 0.7 }}/>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Alert velocity */}
            <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)", borderRadius: 12, padding: 20 }}>
              <div style={{ fontWeight: 600, marginBottom: 16 }}>Alert Velocity (12h)</div>
              <ResponsiveContainer width="100%" height={140}>
                <LineChart data={timeline}>
                  <XAxis dataKey="time" tick={{ fill: "#4a5568", fontSize: 10 }} axisLine={false} tickLine={false}/>
                  <YAxis tick={{ fill: "#4a5568", fontSize: 10 }} axisLine={false} tickLine={false}/>
                  <Tooltip content={<CustomTooltip />}/>
                  <Line type="monotone" dataKey="total" stroke="#4dffb4" strokeWidth={2} dot={false} name="Total"/>
                  <Line type="monotone" dataKey="critical" stroke="#ff4458" strokeWidth={2} dot={false} name="Critical" strokeDasharray="4 2"/>
                </LineChart>
              </ResponsiveContainer>
            </div>
          </>)}

        </div>
      </div>
      <style>{`
        @keyframes slideIn { from { transform: translateX(20px); opacity: 0; } to { transform: none; opacity: 1; } }
        ::-webkit-scrollbar { width: 6px; height: 6px; }
        ::-webkit-scrollbar-track { background: transparent; }
        ::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 3px; }
        button:hover { opacity: 0.85; }
        input::placeholder { color: #4a5568; }
      `}</style>
    </div>
  );
}
