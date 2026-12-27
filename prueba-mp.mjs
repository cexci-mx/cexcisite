import { llave, crearOrden, leerOrden, estadoDe, precioLenguaje } from "./netlify/lib/mercadopago.mjs";
const t = llave("deploy-preview"), precio = precioLenguaje();
const o = await crearOrden(t, { ref: "LEN-lunes-" + Date.now().toString(16) + "abcd", grupo: "lunes", origen: process.env.DEPLOY_PRIME_URL, precio });
const l = await leerOrden(t, o.id);
const ok = /^ORDTST/.test(o.id) && /mercadopago\./.test(o.checkout_url) && estadoDe(l, precio.monto) === "pendiente";
console.log("RESULTADO", ok, o.id.slice(0, 6), l.status, l.status_detail);
process.exit(ok ? 0 : 1);
