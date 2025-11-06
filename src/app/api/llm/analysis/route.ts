import { NextResponse } from "next/server";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const token = process.env.ZELL_AI_TOKEN;
    if (!token) {
      return NextResponse.json({ error: "Missing ZELL_AI_TOKEN" }, { status: 500 });
    }

    const r = await fetch("https://ai.zell.mx/chat", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "ZellDashboard/1.0"
      },
      body: JSON.stringify(body),
    });

    const status = r.status;
    const ct = r.headers.get("content-type") || "";

    // Intenta JSON primero
    if (ct.includes("application/json")) {
      const json = await r.json();
      // Regresa TODO, incluso si upstream mandó error (status 4xx/5xx),
      // para que el frontend lo pueda mostrar.
      return NextResponse.json({ upstream: json, status, contentType: ct }, { status });
    }

    // Si no es JSON, devuelve texto y status
    const text = await r.text();
    console.error("[/api/llm/analysis] upstream non-JSON", status, ct, text.slice(0, 300));
    return NextResponse.json(
      { error: "Upstream responded non-JSON", status, contentType: ct, bodySnippet: text.slice(0, 800) },
      { status }
    );
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Proxy error" }, { status: 500 });
  }
}
