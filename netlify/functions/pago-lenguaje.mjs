// Pago del taller de Lenguaje cinematográfico: crea el cobro y comprueba si se pagó.
import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";
import { GRUPOS, precioLenguaje, llave, crearOrden, leerOrden, estadoDe } from "../lib/mercadopago.mjs";

export const config = { path: ["/api/pago/lenguaje", "/api/pago/estado"] };

const json = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

export default async (req, context) => {
  const url = new URL(req.url), contexto = context?.deploy?.context || "";
  const token = llave(contexto);
  const registros = () => getStore({ name: contexto === "production" ? "pagos" : "pagos-prueba", consistency: "strong" });
  try {
    if (url.pathname.endsWith("/estado")) {
      const id = url.searchParams.get("order_id") || "";
      if (!token || !/^[A-Za-z0-9]{10,60}$/.test(id)) return json({ estado: "desconocido" }, 400);
      const orden = await leerOrden(token, id);
      const r = await registros().get(String(orden.external_reference || ""), { type: "json" });
      if (!r || r.orden !== id) return json({ estado: "desconocido" }, 404);
      const estado = estadoDe(orden, r.monto);
      if (estado !== r.estado) await registros().setJSON(r.ref, { ...r, estado, actualizado: new Date().toISOString() });
      return json({ estado, grupo: r.grupo, monto: r.monto, concepto: r.concepto });
    }
    const precio = precioLenguaje();
    if (req.method === "GET") return json({ disponible: !!token, ...precio });
    if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
    if (!token) return json({ error: "El pago en línea no está disponible" }, 503);
    const b = await req.json().catch(() => ({}));
    const grupo = String(b.grupo || "").toLowerCase(), nombre = String(b.nombre || "").trim().slice(0, 120);
    const whatsapp = String(b.whatsapp || "").replace(/\D/g, "").slice(-10);
    if (!Object.hasOwn(GRUPOS, grupo) || !nombre || whatsapp.length !== 10) return json({ error: "Faltan datos del registro" }, 400);
    const ref = `LEN-${grupo}-${crypto.randomBytes(8).toString("hex")}`;
    const orden = await crearOrden(token, { ref, grupo, origen: url.origin, precio });
    if (!orden.id || !/^https:\/\/[^/]*mercadopago\.[^/]+\//.test(orden.checkout_url || "")) throw new Error("Respuesta sin enlace de pago");
    // Seguro: la vista previa solo cobra de prueba y el sitio publicado solo cobra de verdad.
    if (/^ORDTST/i.test(orden.id) === (contexto === "production")) {
      console.error("pago-lenguaje: la llave no corresponde a este entorno");
      return json({ error: "La llave de Mercado Pago no corresponde a este entorno", codigo: "llave_equivocada" }, 503);
    }
    await registros().setJSON(ref, { ref, orden: orden.id, nombre, whatsapp, grupo, ...precio, estado: "pendiente", creado: new Date().toISOString() });
    return json({ url: orden.checkout_url });
  } catch (e) {
    console.error("pago-lenguaje", e.message);
    return json({ error: "No se pudo conectar con Mercado Pago" }, 502);
  }
};
