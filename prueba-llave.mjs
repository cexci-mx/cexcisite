// Comprueba que la llave de prueba exista y que Mercado Pago la acepte. Nunca la imprime.
const t = (process.env.MP_ACCESS_TOKEN_TEST || "").trim();
if (!t) { console.log("RESULTADO: falta la variable"); process.exit(1); }
const r = await fetch("https://api.mercadopago.com/users/me", { headers: { Authorization: `Bearer ${t}` } });
console.log("RESULTADO: Mercado Pago respondió", r.status);
const u = await r.json(); process.exit((u.tags || []).includes("test_user") ? 0 : 1);
