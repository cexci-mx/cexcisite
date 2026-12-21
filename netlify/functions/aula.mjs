// Aula CEXCI: accesos con contraseña, una sesión por persona, corpus por módulo y avances.
// Datos en Netlify Blobs. No guarda contraseñas: solo su hash (scrypt).
import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";

export const config = { path: "/api/aula/*" };

const MAX_SESIONES = Math.max(1, parseInt(process.env.AULA_MAX_SESIONES || "1", 10));
const MAX_ARCHIVO = 4.5 * 1024 * 1024; // límite de la prueba; los videos irán a Drive
const DIAS_SESION = 14;

const datos = () => getStore({ name: "aula", consistency: "strong" });
const archivos = () => getStore({ name: "aula-archivos", consistency: "strong" });

const json = (d, status = 200, headers = {}) =>
  new Response(JSON.stringify(d), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
const error = (msg, status = 400, extra = {}) => json({ error: msg, ...extra }, status);

const limpiaCorreo = (e) => String(e || "").trim().toLowerCase();
const llave = (e) => crypto.createHash("sha256").update(limpiaCorreo(e)).digest("hex").slice(0, 40);
const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");
const nuevoId = () => crypto.randomBytes(9).toString("base64url");

function hashContrasena(p, salt = crypto.randomBytes(16).toString("hex")) {
  return { salt, hash: crypto.scryptSync(p, salt, 64).toString("hex") };
}
function contrasenaValida(p, u) {
  if (!u?.hash || !u?.salt) return false;
  const a = crypto.scryptSync(String(p), u.salt, 64);
  const b = Buffer.from(u.hash, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function contrasenaTemporal() {
  const abc = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let s = "";
  for (const b of crypto.randomBytes(12)) s += abc[b % abc.length];
  return s.slice(0, 4) + "-" + s.slice(4, 8) + "-" + s.slice(8, 12);
}
function iguales(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Corpus inicial de la prueba; en cuanto la administración edita el corpus, se guarda el suyo.
const CORPUS_INICIAL = [
  { id: "ini-architecton", modulo: 3, titulo: "Architecton", direccion: "Viktor Kossakovsky, 2024", lib: "768691", vid: "8903b0ec-3d52-4109-92c5-5d8b8befec46", nota: "Un ensayo visual sobre la piedra, el concreto y lo que la arquitectura revela de una sociedad." },
  { id: "ini-revolucion", modulo: 6, titulo: "México, la revolución congelada", direccion: "Raymundo Gleyzer, 1971", lib: "768691", vid: "b0a80567-2b51-4ec7-9f53-c3859b566c2e", nota: "Prohibida en México por más de 30 años; hoy en versión restaurada." },
];
const leerCorpus = async () => (await datos().get("corpus", { type: "json" })) || CORPUS_INICIAL.slice();

const leerUsuario = (k) => datos().get("usuarios/" + k, { type: "json" });
const guardarUsuario = (k, u) => datos().setJSON("usuarios/" + k, u);

function leerCookie(req, nombre) {
  for (const p of (req.headers.get("cookie") || "").split(/;\s*/)) {
    const i = p.indexOf("=");
    if (i > 0 && p.slice(0, i) === nombre) return decodeURIComponent(p.slice(i + 1));
  }
  return null;
}
const cookieSesion = (v) =>
  `aula=${v || ""}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${v ? 60 * 60 * 24 * DIAS_SESION : 0}`;

async function sesion(req) {
  const c = leerCookie(req, "aula");
  if (!c) return { err: "sin_sesion" };
  const [k, t] = c.split(".");
  if (!k || !t) return { err: "sin_sesion" };
  const u = await leerUsuario(k);
  if (!u || u.baja) return { err: "sin_sesion" };
  const h = sha(t);
  const s = (u.sesiones || []).find((x) => x.h === h);
  if (!s) return { err: (u.expulsadas || []).includes(h) ? "otra_sesion" : "sin_sesion" };
  if (Date.now() - s.creada > DIAS_SESION * 864e5) return { err: "sin_sesion" };
  return { k, u };
}
const publico = (u) => ({ email: u.email, nombre: u.nombre, rol: u.rol, debeCambiar: !!u.debeCambiar });

async function cuerpo(req) {
  try { return await req.json(); } catch { return {}; }
}

async function listar(prefijo) {
  const { blobs } = await datos().list({ prefix: prefijo });
  const out = [];
  for (const b of blobs) {
    const v = await datos().get(b.key, { type: "json" });
    if (v) out.push(v);
  }
  return out;
}

async function crearUsuario({ email, nombre, rol, contrasena, debeCambiar }) {
  const k = llave(email);
  const { salt, hash } = hashContrasena(contrasena);
  const u = {
    email: limpiaCorreo(email), nombre: String(nombre || "").trim(), rol,
    salt, hash, debeCambiar, sesiones: [], creado: Date.now(), fallos: 0, bloqueoHasta: 0,
  };
  await guardarUsuario(k, u);
  return u;
}

export default async (req) => {
  const url = new URL(req.url);
  const ruta = url.pathname.replace(/^\/api\/aula\/?/, "").replace(/\/$/, "");
  const m = req.method;

  try {
    // ---------- alta inicial de la administración ----------
    if (ruta === "alta" && m === "GET") {
      const hay = await datos().get("config/admin", { type: "json" });
      return json({ abierta: !hay && !!process.env.AULA_CODIGO_ALTA, configurada: !!process.env.AULA_CODIGO_ALTA });
    }
    if (ruta === "alta" && m === "POST") {
      const codigo = process.env.AULA_CODIGO_ALTA;
      if (!codigo) return error("Falta configurar AULA_CODIGO_ALTA en Netlify.", 403);
      if (await datos().get("config/admin", { type: "json" })) return error("La administración ya existe.", 403);
      const b = await cuerpo(req);
      if (!iguales(b.codigo || "", codigo)) return error("Código incorrecto.", 403);
      if (!/^\S+@\S+\.\S+$/.test(limpiaCorreo(b.email))) return error("Correo no válido.");
      if (String(b.contrasena || "").length < 8) return error("La contraseña debe tener al menos 8 caracteres.");
      await crearUsuario({ email: b.email, nombre: b.nombre || "Administración", rol: "admin", contrasena: b.contrasena, debeCambiar: false });
      await datos().setJSON("config/admin", { email: limpiaCorreo(b.email), fecha: Date.now() });
      return json({ ok: true });
    }

    // ---------- entrar y salir ----------
    if (ruta === "entrar" && m === "POST") {
      const b = await cuerpo(req);
      const k = llave(b.email);
      const u = await leerUsuario(k);
      const msg = "Correo o contraseña incorrectos.";
      if (!u || u.baja) return error(msg, 401);
      if (u.bloqueoHasta && u.bloqueoHasta > Date.now())
        return error("Demasiados intentos. Espera 15 minutos o pide a CEXCI que restablezca tu contraseña.", 429);
      if (!contrasenaValida(b.contrasena || "", u)) {
        u.fallos = (u.fallos || 0) + 1;
        if (u.fallos >= 5) { u.bloqueoHasta = Date.now() + 15 * 60e3; u.fallos = 0; }
        await guardarUsuario(k, u);
        return error(msg, 401);
      }
      const token = crypto.randomBytes(32).toString("base64url");
      u.sesiones = (u.sesiones || []).concat({ h: sha(token), creada: Date.now(), disp: (req.headers.get("user-agent") || "").slice(0, 120) });
      const cerradas = Math.max(0, u.sesiones.length - MAX_SESIONES);
      u.expulsadas = (u.expulsadas || []).concat(u.sesiones.slice(0, cerradas).map((x) => x.h)).slice(-10);
      u.sesiones = u.sesiones.slice(-MAX_SESIONES);
      u.fallos = 0; u.bloqueoHasta = 0; u.ultimoAcceso = Date.now();
      await guardarUsuario(k, u);
      return json({ ok: true, usuario: publico(u), cerroOtra: cerradas > 0 }, 200, { "set-cookie": cookieSesion(k + "." + token) });
    }

    const s = await sesion(req);
    if (ruta === "salir" && m === "POST") {
      if (!s.err) {
        const t = (leerCookie(req, "aula") || "").split(".")[1] || "";
        s.u.sesiones = (s.u.sesiones || []).filter((x) => x.h !== sha(t));
        await guardarUsuario(s.k, s.u);
      }
      return json({ ok: true }, 200, { "set-cookie": cookieSesion("") });
    }
    if (s.err) {
      const msg = s.err === "otra_sesion"
        ? "Tu sesión se cerró porque entraste desde otro dispositivo."
        : "Inicia sesión para continuar.";
      return error(msg, 401, { codigo: s.err });
    }
    const { k, u } = s;

    if (ruta === "yo" && m === "GET") return json({ usuario: publico(u) });

    if (ruta === "contrasena" && m === "POST") {
      const b = await cuerpo(req);
      if (!contrasenaValida(b.actual || "", u)) return error("La contraseña actual no coincide.", 403);
      if (String(b.nueva || "").length < 8) return error("La contraseña nueva debe tener al menos 8 caracteres.");
      if (b.nueva === b.actual) return error("Elige una contraseña distinta a la actual.");
      Object.assign(u, hashContrasena(b.nueva));
      u.debeCambiar = false;
      await guardarUsuario(k, u);
      return json({ ok: true, usuario: publico(u) });
    }

    if (u.debeCambiar) return error("Primero cambia tu contraseña temporal.", 403, { codigo: "debe_cambiar" });

    // ---------- corpus ----------
    if (ruta === "corpus" && m === "GET") {
      const lista = (await leerCorpus());
      return json({ corpus: lista });
    }

    // ---------- avances ----------
    if (ruta === "entregas" && m === "GET") {
      const lista = await listar("entregas/" + k + "/");
      lista.sort((a, b) => b.fecha - a.fecha);
      return json({ entregas: lista });
    }
    if (ruta === "entregas" && m === "POST") {
      const modulo = parseInt(url.searchParams.get("modulo") || "0", 10);
      const nombre = (url.searchParams.get("nombre") || "archivo").slice(0, 160);
      const nota = (url.searchParams.get("nota") || "").slice(0, 600);
      if (!(modulo >= 0 && modulo <= 6)) return error("Módulo no válido.");
      const buf = Buffer.from(await req.arrayBuffer());
      if (!buf.length) return error("El archivo está vacío.");
      if (buf.length > MAX_ARCHIVO) return error("En esta prueba el límite es de 4.5 MB por archivo.", 413);
      const id = nuevoId();
      const tipo = (req.headers.get("content-type") || "application/octet-stream").slice(0, 100);
      await archivos().set(id, buf, { metadata: { tipo, nombre } });
      const meta = { id, k, email: u.email, nombre: u.nombre, modulo, archivo: nombre, tipo, tam: buf.length, nota, fecha: Date.now() };
      await datos().setJSON("entregas/" + k + "/" + id, meta);
      return json({ ok: true, entrega: meta });
    }
    if (ruta === "entregas" && m === "DELETE") {
      const id = url.searchParams.get("id") || "";
      const meta = await datos().get("entregas/" + k + "/" + id, { type: "json" });
      if (!meta) return error("No existe.", 404);
      await archivos().delete(id);
      await datos().delete("entregas/" + k + "/" + id);
      return json({ ok: true });
    }
    if (ruta === "archivo" && m === "GET") {
      const id = url.searchParams.get("id") || "";
      const de = url.searchParams.get("de") || k;
      if (de !== k && u.rol !== "admin") return error("Sin permiso.", 403);
      const meta = await datos().get("entregas/" + de + "/" + id, { type: "json" });
      if (!meta) return error("No existe.", 404);
      const data = await archivos().get(id, { type: "arrayBuffer" });
      if (!data) return error("No existe.", 404);
      return new Response(data, {
        headers: {
          "content-type": meta.tipo || "application/octet-stream",
          "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(meta.archivo)}`,
          "cache-control": "no-store",
        },
      });
    }

    // ---------- administración ----------
    if (ruta.startsWith("admin/")) {
      if (u.rol !== "admin") return error("Sin permiso.", 403);
      const r = ruta.slice(6);

      if (r === "personas" && m === "GET") {
        const lista = (await listar("usuarios/")).map((x) => ({
          email: x.email, nombre: x.nombre, rol: x.rol, debeCambiar: !!x.debeCambiar, baja: !!x.baja,
          sesiones: (x.sesiones || []).length, ultimoAcceso: x.ultimoAcceso || null, creado: x.creado,
        }));
        lista.sort((a, b) => (a.rol === b.rol ? a.nombre.localeCompare(b.nombre) : a.rol === "admin" ? -1 : 1));
        return json({ personas: lista });
      }
      if (r === "personas" && m === "POST") {
        const b = await cuerpo(req);
        if (!/^\S+@\S+\.\S+$/.test(limpiaCorreo(b.email))) return error("Correo no válido.");
        const existe = await leerUsuario(llave(b.email));
        if (existe && !existe.baja) return error("Ese correo ya tiene acceso.");
        const temporal = contrasenaTemporal();
        await crearUsuario({ email: b.email, nombre: b.nombre, rol: b.rol === "admin" ? "admin" : "estudiante", contrasena: temporal, debeCambiar: true });
        return json({ ok: true, temporal });
      }
      if (r === "restablecer" && m === "POST") {
        const b = await cuerpo(req);
        const kk = llave(b.email);
        const x = await leerUsuario(kk);
        if (!x) return error("No existe.", 404);
        const temporal = contrasenaTemporal();
        Object.assign(x, hashContrasena(temporal), { debeCambiar: true, sesiones: [], fallos: 0, bloqueoHasta: 0, baja: false });
        await guardarUsuario(kk, x);
        return json({ ok: true, temporal });
      }
      if (r === "cerrar-sesiones" && m === "POST") {
        const b = await cuerpo(req);
        const kk = llave(b.email);
        const x = await leerUsuario(kk);
        if (!x) return error("No existe.", 404);
        x.sesiones = [];
        await guardarUsuario(kk, x);
        return json({ ok: true });
      }
      if (r === "baja" && m === "POST") {
        const b = await cuerpo(req);
        const kk = llave(b.email);
        if (kk === k) return error("No puedes darte de baja a ti.");
        const x = await leerUsuario(kk);
        if (!x) return error("No existe.", 404);
        x.baja = true; x.sesiones = [];
        await guardarUsuario(kk, x);
        return json({ ok: true });
      }
      if (r === "corpus" && m === "POST") {
        const b = await cuerpo(req);
        const modulo = parseInt(b.modulo, 10);
        if (!(modulo >= 1 && modulo <= 6)) return error("Módulo no válido.");
        if (!b.titulo || !/^\d+$/.test(String(b.lib || "")) || !/^[0-9a-f-]{36}$/i.test(String(b.vid || "")))
          return error("Revisa el título, la librería (solo números) y el ID del video.");
        const lista = (await leerCorpus());
        lista.push({ id: nuevoId(), modulo, titulo: String(b.titulo).slice(0, 160), direccion: String(b.direccion || "").slice(0, 160), lib: String(b.lib), vid: String(b.vid).toLowerCase(), nota: String(b.nota || "").slice(0, 400) });
        await datos().setJSON("corpus", lista);
        return json({ ok: true, corpus: lista });
      }
      if (r === "corpus" && m === "DELETE") {
        const id = url.searchParams.get("id");
        const lista = ((await leerCorpus())).filter((x) => x.id !== id);
        await datos().setJSON("corpus", lista);
        return json({ ok: true, corpus: lista });
      }
      if (r === "entregas" && m === "GET") {
        const lista = await listar("entregas/");
        lista.sort((a, b) => b.fecha - a.fecha);
        return json({ entregas: lista });
      }
    }

    return error("No encontrado.", 404);
  } catch (e) {
    console.error(e);
    return error("Algo falló de nuestro lado. Intenta de nuevo.", 500);
  }
};
