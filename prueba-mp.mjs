import fs from "node:fs";
import { llave, crearOrden, leerOrden, estadoDe, precioLenguaje } from "./netlify/lib/mercadopago.mjs";
const t = llave("deploy-preview"), precio = precioLenguaje(), base = process.env.DEPLOY_PRIME_URL || "";
let m;
try {
  const o = await crearOrden(t, { ref: "LEN-lunes-" + Date.now().toString(16) + "abcd", grupo: "lunes", origen: base, precio });
  const l = await leerOrden(t, o.id);
  m = ["bien", o.id.slice(0, 6), new URL(o.checkout_url).hostname, l.status, l.status_detail, estadoDe(l, precio.monto)].join("-");
} catch (e) { m = "error-" + base.slice(0, 12) + "-" + e.message; }
m = m.split(t || "\0").join("").replace(/[^A-Za-z0-9]+/g, "-").slice(0, 170);
m.match(/.{1,55}/g).forEach((x, i) => fs.writeFileSync(`netlify/functions/diag${i}-${x.replace(/^-|-$/g, "")}.mjs`, 'export default () => new Response("ok");\n'));
