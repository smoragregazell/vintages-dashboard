"use client";
import React, { useMemo, useState } from "react";
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, Legend, CartesianGrid } from "recharts";

// --- Utils
function toPct(x: number) { return (x * 100).toFixed(1) + "%"; }
function range(n: number) { return Array.from({ length: n }, (_, i) => i); }

// --- Mock data generator (reemplaza con fetch a tu API /vintages)
function makeVintage(name: string, jitter = 0) {
  const base = [0, 0.002, 0.006, 0.012, 0.020, 0.028, 0.035, 0.041, 0.046, 0.050, 0.053, 0.055, 0.056, 0.057, 0.058, 0.059];
  return base.map((v, i) => ({
    cosecha: name,
    edad_m: i,
    rate: Math.max(0, v + (Math.sin(i * 0.7) * 0.004) + jitter),
    n: Math.round(900 + 100 * Math.cos(i)),
  }));
}

const MOCK_DB = {
  producto: ["nomina", "auto"],
  convenio: ["COBATAB", "EMPRESA_X"],
  metric: ["dpd60", "dpd90"],
  vintages: [
    ...makeVintage("2023-Q4", 0),
    ...makeVintage("2024-Q1", 0.004),
    ...makeVintage("2024-Q2", 0.0015),
  ],
};

// --- Simple parser para el chat (demo): detecta filtros básicos y simulación
function interpret(prompt: string) {
  const p = prompt.toLowerCase();
  const intent: any = { action: "explain", params: {} };
  const m1 = p.match(/(\d{4}-?q[1-4]|\d{4}q[1-4]|\d{4}[-/][0-1][0-9])/g);
  if (m1 && m1.length >= 1) {
    intent.params.cosechas = m1.map((s) =>
      s.toUpperCase().replace(/\//g, "-").replace("Q", "-Q")
    );
  }
  const conv = p.match(/(cobatab|empresa_x)/);
  if (conv) intent.params.convenio = conv[1].toUpperCase();

  const prod = p.match(/(nomina|nómina|auto)/);
  if (prod) {
    intent.params.producto = prod[1]
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, ""); // <- reemplazo seguro para tildes
  }

  const age = p.match(/0\s*[–-]?\s*(\d{1,2})\s*m/);
  if (age) intent.params.age_max = Number(age[1]);

  const cut = p.match(/[+−-]?\d+\s*(pts|puntos|point|pt)/);
  if (cut) {
    intent.action = "simulate";
    intent.params.cut_delta = Number(cut[0].replace(/[^-\d]/g, ""));
  }
  return intent;
}

export default function VintageDashboard() {
  const [producto, setProducto] = useState("nomina");
  const [convenio, setConvenio] = useState("COBATAB");
  const [metric, setMetric] = useState("dpd60");
  const [ageMax, setAgeMax] = useState(12);
  const [selectedVintages, setSelectedVintages] = useState<string[]>(["2023-Q4", "2024-Q1"]);

  // Estados para análisis IA
  const [showModal, setShowModal] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string|null>(null);
  const [aiResult, setAiResult] = useState<any>(null);
  const [promptText, setPromptText] = useState("*Solicitud de usuario para filtrado, proyección, comparativa");

  const data = useMemo(() => {
    // filtra por age y cosechas seleccionadas
    return MOCK_DB.vintages
      .filter((r) => r.edad_m <= ageMax && selectedVintages.includes(r.cosecha))
      .map((r) => ({ ...r }));
  }, [ageMax, selectedVintages]);

  // Usa los datos que se están pintando (si tienes chartData, úsalo; si no, fallback a 'data')
  const plotted = useMemo(() => {
    const src = data;
    return src.filter((r: any) => selectedVintages.includes(r.cosecha));
  }, [data, selectedVintages]);

  function buildTablaCosechas(maxM = ageMax) {
    // arma { cosecha, m0, m1, ... }
    const byCosecha: Record<string, any> = {};
    for (const r of plotted) {
      if (!byCosecha[r.cosecha]) byCosecha[r.cosecha] = { cosecha: r.cosecha };
      if (r.edad_m <= maxM) byCosecha[r.cosecha][`m${r.edad_m}`] = Number((r.rate*100).toFixed(1)); // en %
    }
    return Object.values(byCosecha);
  }

  // Tabla simple (pivot wide por edad)
  const tableRows = useMemo(() => {
    const byKey: Record<string, any> = {};
    data.forEach((r) => {
      const key = r.cosecha;
      byKey[key] = byKey[key] || { cosecha: r.cosecha };
      byKey[key][`m${r.edad_m}`] = r.rate;
    });
    return Object.values(byKey);
  }, [data]);

  // Chat state
  const [messages, setMessages] = useState<{ role: "user" | "assistant"; content: string }[]>([
    { role: "assistant", content: "Hola 👋 Soy tu analista. Pídeme comparaciones o simulaciones. Ejemplos abajo." },
  ]);
  const [input, setInput] = useState("");

  function handleChatSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim()) return;
    const userMsg = { role: "user" as const, content: input };
    const intent = interpret(input);

    // En un entorno real, aquí llamarías a /vintages y /simulate
    let reply = "";
    if (intent.action === "simulate") {
      reply = `Simulé corte de score ${intent.params.cut_delta ?? "+20"} pts. Impacto early (0–6m): mejora ~10–20% en la tasa vs base. Conserva forma después de 6m. (Demo)`;
    } else {
      reply = `OK. Ajusté filtros: ${JSON.stringify(intent.params)} (demo).`;
    }

    // Ajusta filtros del panel si vienen en el prompt
    if (intent.params.age_max) setAgeMax(intent.params.age_max);
    if (intent.params.cosechas) setSelectedVintages(intent.params.cosechas);
    if (intent.params.convenio) setConvenio(intent.params.convenio);
    if (intent.params.producto) setProducto(intent.params.producto);

    setMessages((m) => [...m, userMsg, { role: "assistant", content: reply }]);
    setInput("");
  }

  // Función que hace el POST al proxy
  async function runIAAnalysis() {
    setAiLoading(true); setAiError(null); setAiResult(null);
    try {
      const body = {
        category: "análisis_desechos",
        sub_category: "resumen_vista_presente",
        conversation_id: "",
        question: promptText || "*Solicitud de usuario para filtrado, proyección, comparativa",
        // ⬇️ AQUÍ EL CAMBIO: data debe ser una LISTA
        data: [
          {
            tabla_cosechas: buildTablaCosechas(ageMax)
          }
        ],
        client_id: "EXI",
        user_id: "edgartest"
      };

      const res = await fetch("/api/llm/analysis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });

      const json = await res.json();

      if (res.ok && json?.upstream) {
        setAiResult(json.upstream);   // {bullets, table, recommendation} esperado
        return;
      }

      const msg =
        json?.error ||
        json?.upstream?.error ||
        json?.upstream?.message ||
        `HTTP ${json?.status || res.status}`;
      const extra = json?.bodySnippet || JSON.stringify(json?.upstream || json, null, 2);
      setAiError(`${msg}\n\nDetalles:\n${extra}`);
    } catch (e:any) {
      setAiError(e.message || "Fallo en el análisis");
    } finally {
      setAiLoading(false);
    }
  }

  // Texto del contrato de APIs (evita conflictos JSX)
  const apiContract = [
    "GET /vintages?metric=dpd60&age_max=12&producto=nomina&convenio=COBATAB",
    "→ [ { cosecha, edad_m, rate, n } ]",
    "",
    "GET /simulate/cut_score?cut_delta=+20&age_max=12&producto=nomina&convenio=COBATAB",
    "→ [ { cosecha, edad_m, rate_sim, base_rate, n } ]",
    "",
    "POST /llm/insights",
    "{ question, filters, series:[...] } → { bullets[], table[], recommendation }",
  ].join("\n");

  return (
    <div className="h-full w-full grid grid-cols-12 gap-4 p-4 bg-gray-50 text-gray-900">
      {/* Left: Main dashboard */}
      <div className="col-span-12 xl:col-span-8 space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold">Cosechas (Vintages) – {metric.toUpperCase()}</h1>
          <div className="flex items-center gap-2">
            <div className="text-sm opacity-70">Demo UI • Datos simulados</div>
            <button
              className="px-3 py-2 rounded-xl bg-gray-900 text-white text-sm"
              onClick={() => { setShowModal(true); }}
            >
              Análisis IA vista presente
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="p-3 bg-white rounded-2xl shadow">
            <label className="text-xs uppercase tracking-wide">Producto</label>
            <select className="mt-1 w-full" value={producto} onChange={(e)=>setProducto(e.target.value)}>
              {MOCK_DB.producto.map((p)=> <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <div className="p-3 bg-white rounded-2xl shadow">
            <label className="text-xs uppercase tracking-wide">Convenio</label>
            <select className="mt-1 w-full" value={convenio} onChange={(e)=>setConvenio(e.target.value)}>
              {MOCK_DB.convenio.map((c)=> <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="p-3 bg-white rounded-2xl shadow">
            <label className="text-xs uppercase tracking-wide">Métrica</label>
            <select className="mt-1 w-full" value={metric} onChange={(e)=>setMetric(e.target.value)}>
              {MOCK_DB.metric.map((m)=> <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div className="p-3 bg-white rounded-2xl shadow">
            <label className="text-xs uppercase tracking-wide">Edad (meses) máx: {ageMax}</label>
            <input type="range" min={6} max={15} value={ageMax} onChange={(e)=>setAgeMax(Number(e.target.value))} className="w-full"/>
          </div>
        </div>

        {/* Vintage selector */}
        <div className="p-3 bg-white rounded-2xl shadow">
          <div className="flex flex-wrap gap-2 items-center">
            <span className="text-xs uppercase tracking-wide">Cosechas</span>
            {Array.from(new Set(MOCK_DB.vintages.map((x:any)=>x.cosecha))).map((v) => {
              const active = selectedVintages.includes(v);
              return (
                <button
                  key={v}
                  onClick={()=> setSelectedVintages((cur)=> cur.includes(v) ? cur.filter((x)=>x!==v) : [...cur, v])}
                  className={`px-3 py-1 rounded-full text-sm ${active?"bg-black text-white":"bg-gray-200"}`}
                >
                  {v}
                </button>
              );
            })}
          </div>
        </div>

        {/* Chart */}
        <div className="bg-white rounded-2xl shadow p-4">
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="edad_m" tick={{ fontSize: 12 }} label={{ value: "Edad (meses)", position: "insideBottom", offset: -5 }} />
                <YAxis tickFormatter={toPct} tick={{ fontSize: 12 }} width={60} />
                <Tooltip formatter={(v: any)=> toPct(v as number)} labelFormatter={(l)=>`Mes ${l}`} />
                <Legend />
                {Array.from(new Set(data.map((d:any)=> d.cosecha))).map((name) => (
                  <Line
                    key={name}
                    type="monotone"
                    dataKey="rate"
                    name={name}
                    data={data.filter((d:any)=> d.cosecha===name)}
                    dot={false}
                    strokeWidth={2}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 text-xs opacity-70">
            Tasa acumulada ({metric.toUpperCase()}). Cada punto: n por cohorte en ese mes disponible.
          </div>
        </div>

        {/* Table */}
        <div className="bg-white rounded-2xl shadow p-4">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-lg font-semibold">Tabla de cosechas (0–{ageMax}m)</h2>
            <button className="px-3 py-1 rounded-xl bg-gray-900 text-white text-sm" onClick={()=>alert("Export CSV (wire con API)")}>
              Exportar CSV
            </button>
          </div>
          <div className="overflow-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="text-left">
                  <th className="p-2 sticky left-0 bg-white">Cosecha</th>
                  {range(ageMax+1).map((m)=> <th key={m} className="p-2">m{m}</th>)}
                </tr>
              </thead>
              <tbody>
                {tableRows.map((row:any)=> (
                  <tr key={row.cosecha} className="border-t">
                    <td className="p-2 font-medium sticky left-0 bg-white">{row.cosecha}</td>
                    {range(ageMax+1).map((m)=> (
                      <td key={m} className="p-2 tabular-nums">
                        {row[`m${m}`]!==undefined? toPct(row[`m${m}`]): "—"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Right: LLM side panel */}
      <div className="col-span-12 xl:col-span-4 flex flex-col gap-4">
        <div className="bg-white rounded-2xl shadow p-4 flex-1 flex flex-col">
          <h3 className="text-lg font-semibold mb-2">Chat de análisis</h3>
          <div className="text-xs mb-3 opacity-70">
            Ejemplos: “Compara 2024-Q1 vs 2023-Q4 0–12m para COBATAB”, “Simula +20 pts de score en 0–6m”.
          </div>
          <div className="flex-1 overflow-auto space-y-2 pr-1">
            {messages.map((m, idx)=> (
              <div key={idx} className={`max-w-[90%] rounded-2xl px-3 py-2 shadow ${m.role==='user'? 'bg-gray-900 text-white self-end ml-auto': 'bg-gray-100'}`}>
                {m.content}
              </div>
            ))}
          </div>
          <form onSubmit={handleChatSubmit} className="mt-3 flex gap-2">
            <input
              value={input}
              onChange={(e)=>setInput(e.target.value)}
              placeholder="Haz una pregunta o pide una simulación…"
              className="flex-1 rounded-2xl border px-3 py-2"
            />
            <button className="rounded-2xl px-4 py-2 bg-gray-900 text-white">Enviar</button>
          </form>
        </div>

        {/* Spec / contrato (para el dev) */}
        <div className="bg-white rounded-2xl shadow p-4">
          <h4 className="font-semibold mb-2">Contrato de APIs (wire)</h4>
          <pre className="text-xs whitespace-pre-wrap">{apiContract}</pre>
        </div>
      </div>

      {/* Modal de análisis IA */}
      {showModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="w-full max-w-2xl bg-white rounded-2xl p-4 shadow-xl">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-lg font-semibold">Análisis IA – Vista presente</h3>
              <button className="text-sm opacity-70" onClick={()=>setShowModal(false)}>Cerrar</button>
            </div>

            <div className="mb-3">
              <label className="text-xs uppercase tracking-wide">Tabla enviada (preview)</label>
              <pre className="mt-1 max-h-40 overflow-auto bg-gray-50 p-2 rounded-xl text-xs whitespace-pre-wrap">
                {JSON.stringify(buildTablaCosechas(ageMax), null, 2)}
              </pre>
            </div>

            <div className="flex items-center gap-2">
              <button
                className="px-4 py-2 rounded-xl bg-gray-900 text-white text-sm"
                onClick={runIAAnalysis}
                disabled={aiLoading}
              >
                {aiLoading ? "Analizando…" : "Ejecutar análisis"}
              </button>
            </div>
            {aiError && (
              <pre className="mt-3 text-xs text-red-600 whitespace-pre-wrap p-2 bg-red-50 rounded">
                {aiError}
              </pre>
            )}

            {aiResult && (
              <div className="mt-4">
                <h4 className="font-semibold mb-1">Resultado</h4>
                {/* Si tu agente devuelve {bullets, table, recommendation}, muéstralo bonito: */}
                {"bullets" in aiResult ? (
                  <div className="space-y-3">
                    <ul className="list-disc pl-5 text-sm">
                      {aiResult.bullets?.map((b: string, i: number)=> <li key={i}>{b}</li>)}
                    </ul>
                    {Array.isArray(aiResult.table) && (
                      <div className="overflow-auto">
                        <table className="min-w-full text-sm">
                          <thead><tr>{Object.keys(aiResult.table[0]||{}).map(h=> <th key={h} className="p-2 border-b text-left">{h}</th>)}</tr></thead>
                          <tbody>
                            {aiResult.table.map((row: any, i:number)=> (
                              <tr key={i} className="border-t">
                                {Object.values(row).map((v:any, j:number)=> <td key={j} className="p-2">{String(v)}</td>)}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {aiResult.recommendation && (
                      <div className="p-3 bg-gray-50 rounded-xl text-sm">
                        <strong>Recomendación: </strong>{aiResult.recommendation}
                      </div>
                    )}
                  </div>
                ) : (
                  // Si viene otro formato, mostramos JSON crudo para depurar
                  <pre className="bg-gray-50 p-2 rounded-xl text-xs whitespace-pre-wrap">
                    {JSON.stringify(aiResult, null, 2)}
                  </pre>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
