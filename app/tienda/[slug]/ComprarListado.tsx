"use client";

// «Agregar al carrito» en los listados de la tienda (búsqueda, categorías, ofertas; pedido de Fer, 14/12): la cantidad
// con − y + y el botón, sin entrar al producto ni salir de la pantalla. Al agregar, la foto vuela al carrito del
// encabezado (como en Mercado Libre), el número del carrito salta y abajo aparece el aviso con «Ver carrito».
// Un producto con varias variaciones (color, medida…) o en preventa no se puede agregar desde acá: «Ver opciones».

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { agregarDesdeListado } from "./acciones";

type Props = {
  slug: string; productoId: number; variacionId: number; stock: number; variaciones: number; preventa: boolean;
  titulo: string; href: string; carrito: string; checkout: string; compacto?: boolean;
};

const sinMovimiento = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** El carrito que se ve en pantalla (el del encabezado o, en el celular, el de la barra de abajo). */
function carritoVisible(): HTMLElement | null {
  const xs = [...document.querySelectorAll<HTMLElement>("[data-carrito]")];
  return xs.find((x) => { const r = x.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight; }) ?? xs[0] ?? null;
}

/** La foto del producto «vuela» hasta el carrito, y el carrito salta. */
function volarAlCarrito(origen: HTMLElement | null) {
  const destino = carritoVisible();
  if (!destino) return;
  const saltar = () => destino.animate([{ transform: "scale(1)" }, { transform: "scale(1.35)" }, { transform: "scale(0.9)" }, { transform: "scale(1)" }], { duration: 450, easing: "ease-out" });
  const foto = origen?.querySelector("img");
  if (!foto || sinMovimiento()) { saltar(); return; }
  const a = foto.getBoundingClientRect(), b = destino.getBoundingClientRect();
  const lado = Math.min(a.width, a.height, 160);
  const copia = foto.cloneNode() as HTMLImageElement;
  Object.assign(copia.style, {
    position: "fixed", left: `${a.left + (a.width - lado) / 2}px`, top: `${a.top + (a.height - lado) / 2}px`, width: `${lado}px`, height: `${lado}px`,
    objectFit: "contain", zIndex: "60", pointerEvents: "none", borderRadius: "12px", background: "white", boxShadow: "0 6px 20px rgba(0,0,0,.25)", opacity: "1",
  });
  document.body.appendChild(copia);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const vuelo = copia.animate([
    { transform: "translate(0, 0) scale(1)", opacity: 1 },
    { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 80}px) scale(0.6)`, opacity: 0.95, offset: 0.5 },
    { transform: `translate(${dx}px, ${dy}px) scale(0.12)`, opacity: 0.4 },
  ], { duration: 750, easing: "cubic-bezier(.5,0,.75,.4)" });
  vuelo.onfinish = () => { copia.remove(); saltar(); };
}

export default function ComprarListado(p: Props) {
  const [cantidad, setCantidad] = useState(1);
  const [ocupado, empezar] = useTransition();
  const [hecho, setHecho] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [montado, setMontado] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => setMontado(true), []);
  useEffect(() => { if (!aviso) return; const x = setTimeout(() => setAviso(null), aviso.ok ? 4000 : 6000); return () => clearTimeout(x); }, [aviso]);

  if (p.stock <= 0 && !p.preventa) return null;
  if (p.variaciones > 1 || p.preventa) {
    return (
      <Link href={p.href} className="mt-2 inline-flex h-9 items-center justify-center self-start rounded-md bg-[var(--boton-claro)] px-4 text-sm font-semibold text-[var(--boton)] hover:bg-[var(--boton-claro-hover)]">
        {p.preventa ? "Ver la preventa" : "Elegir opción"}
      </Link>
    );
  }
  const tope = Math.min(999, p.stock);
  const agregar = () => {
    const tarjeta = caja.current?.closest<HTMLElement>("[data-tarjeta]") ?? null;
    empezar(async () => {
      const r = await agregarDesdeListado(p.slug, p.productoId, p.variacionId, cantidad);
      if ("error" in r) { setAviso({ ok: false, texto: r.error }); return; }
      volarAlCarrito(tarjeta);
      setHecho(true);
      setTimeout(() => setHecho(false), 1800);
      setAviso({ ok: true, texto: `Agregaste ${r.cantidad === 1 ? "1 unidad" : `${r.cantidad} unidades`} de ${p.titulo}` });
      setCantidad(1);
    });
  };
  const boton = "grid h-9 w-9 place-items-center text-lg font-semibold text-[var(--boton)] disabled:text-gray-300";

  return (
    <div ref={caja} className={`mt-2 flex flex-wrap items-center gap-2 ${p.compacto ? "" : "self-start"}`}>
      <div className="inline-flex items-center rounded-md border border-[var(--linea)] bg-white" aria-label="Cantidad">
        <button type="button" className={boton} onClick={() => setCantidad((n) => Math.max(1, n - 1))} disabled={cantidad <= 1 || ocupado} aria-label="Una menos">−</button>
        <input type="number" inputMode="numeric" min={1} max={tope} value={cantidad} aria-label="Cantidad de unidades"
          onChange={(e) => setCantidad(Math.max(1, Math.min(tope, Math.trunc(Number(e.target.value)) || 1)))}
          className="h-9 w-12 border-x border-[var(--linea)] text-center text-sm font-semibold text-[var(--texto)] outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
        <button type="button" className={boton} onClick={() => setCantidad((n) => Math.min(tope, n + 1))} disabled={cantidad >= tope || ocupado} aria-label="Una más">+</button>
      </div>
      <button type="button" onClick={agregar} disabled={ocupado}
        className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-md px-4 text-sm font-semibold text-white transition-colors disabled:opacity-70 ${hecho ? "bg-[var(--verde)]" : "bg-[var(--boton)] hover:bg-[var(--boton-hover)]"} ${p.compacto ? "flex-1" : ""}`}>
        {hecho ? <>✓ Agregado</> : ocupado ? "Agregando…" : <>
          <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden><path d="M3 4h2l2.4 11h10.2L20 7H6.2M9 20a1 1 0 1 0 0-.01M17 20a1 1 0 1 0 0-.01" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          Agregar al carrito</>}
      </button>
      {montado && aviso && createPortal(
        <div role="status" className={`fixed bottom-[calc(80px+env(safe-area-inset-bottom))] left-1/2 z-50 flex w-[min(92vw,440px)] -translate-x-1/2 items-center gap-3 rounded-lg px-4 py-3 text-sm shadow-xl lg:bottom-6 ${aviso.ok ? "bg-[#1F2A33] text-white" : "bg-[#C03420] text-white"}`}
          style={{ animation: "subirAviso .25s ease-out" }}>
          <span className="min-w-0 flex-1"><span className="line-clamp-2">{aviso.ok ? "✓ " : ""}{aviso.texto}</span></span>
          {aviso.ok && <>
            <Link href={p.carrito} className="shrink-0 font-semibold underline-offset-2 hover:underline">Ver carrito</Link>
            <Link href={p.checkout} className="shrink-0 rounded-md bg-white px-3 py-1.5 font-semibold text-[#1F2A33] hover:bg-gray-100">Comprar</Link>
          </>}
          <style>{"@keyframes subirAviso{from{transform:translate(-50%,16px);opacity:0}to{transform:translate(-50%,0);opacity:1}}"}</style>
        </div>, document.body)}
    </div>
  );
}
