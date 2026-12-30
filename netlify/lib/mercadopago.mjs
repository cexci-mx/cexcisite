// Mercado Pago, API de Orders (Checkout Pro). La llave vive en Netlify; nunca va en el código.
const API = "https://api.mercadopago.com/v1/orders";
const FIN_PROMO = Date.parse("2026-12-28T00:00:00-06:00");

export const GRUPOS = { lunes: "lunes, desde el 11 de enero", jueves: "jueves, desde el 14 de enero" };

// El precio se decide aquí, nunca en la página.
export function precioLenguaje(ahora = Date.now()) {
  return ahora < FIN_PROMO
    ? { monto: 700, concepto: "febrero y marzo, con enero de regalo" }
    : { monto: 350, concepto: "la mensualidad de enero" };
}
// En el sitio publicado solo se usa la llave real; en las vistas previas, solo la de prueba.
export const llave = (contexto) =>
  (process.env[contexto === "production" ? "MP_ACCESS_TOKEN" : "MP_ACCESS_TOKEN_TEST"] || "").trim();

async function llamar(url, token, init = {}) {
  const r = await fetch(url, {
    ...init, signal: AbortSignal.timeout(12000),
    headers: { accept: "application/json", "content-type": "application/json", authorization: `Bearer ${token}`, ...(init.headers || {}) },
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Mercado Pago ${r.status}: ${JSON.stringify(d.errors || d.message || "").slice(0, 300)}`);
  return d;
}
export function crearOrden(token, { ref, grupo, origen, precio }) {
  const monto = precio.monto.toFixed(2);
  const regreso = `${origen}/talleres/pago-lenguaje.html`;
  return llamar(API, token, {
    method: "POST", headers: { "X-Idempotency-Key": ref },
    body: JSON.stringify({
      type: "online", processing_mode: "manual", total_amount: monto, external_reference: ref,
      items: [{ title: `Taller de Lenguaje cinematográfico, grupo del ${grupo}: ${precio.concepto}`, unit_price: monto, quantity: 1 }],
      config: { online: { success_url: regreso, failure_url: regreso, pending_url: regreso, auto_return: "approved" } },
    }),
  });
}
export const leerOrden = (token, id) => llamar(`${API}/${encodeURIComponent(id)}`, token);

// Solo cuenta como pagado lo que Mercado Pago dice que ya se acreditó, por el monto completo.
export function estadoDe(orden, monto) {
  if (orden.status === "processed" && orden.status_detail === "accredited" && Number(orden.total_amount) === monto) return "pagado";
  return ["canceled", "expired", "failed", "refunded", "charged_back"].includes(orden.status) ? "no_pagado" : "pendiente";
}
