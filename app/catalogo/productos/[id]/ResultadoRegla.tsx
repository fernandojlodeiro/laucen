// El cuadro con lo más importante de la regla de precio (pedido de Fer, 12/10), en letra grande:
//   · regla prendida: a cuánto llevaría cada Clásica (verde si sube, rojo si baja);
//   · regla apagada: qué % estás arriba (rojo) o abajo (verde) de la referencia.
// Sin base: lo usan el cuadro de arriba (servidor) y la vista previa mientras se edita (navegador).

import { formatearNumero } from "@/lib/numeros";
import { textoMargen, type Simulacion } from "@/lib/seguimiento/regla-calculo";

const $ = (n: number) => `$ ${formatearNumero(n, "entero")}`;
const pct = (n: number) => `${Math.abs(n).toLocaleString("es-AR", { maximumFractionDigits: 1 })} %`;
const VERDE = "text-[#1F6E4A]", ROJO = "text-[#C03420]";
/** El % de ganancia sobre el costo al lado de cada precio (Fer, 2/12), chico y gris. */
const M = ({ t }: { t: string }) => (t ? <span className="text-[0.75em] font-normal text-[#5C6B76]">{t}</span> : null);

export default function ResultadoRegla({ s, prendida, titulo }: { s: Simulacion; prendida: boolean; titulo?: string }) {
  if (!s.referencia && !(prendida && s.filas.some((f) => f.nuevo != null))) {
    // Sin a quién comparar, igual se ve la Clásica de hoy con su ganancia (Fer, 10/12).
    const varias = s.filas.length > 1;
    return (
      <div className="grid gap-1">
        {titulo && <b className="text-xs">{titulo}</b>}
        {s.filas.map((f) => (
          <div key={f.sku} className="text-lg leading-snug">
            {varias && <span className="font-mono text-sm mr-2">{f.sku}</span>}
            {f.actual == null ? <span className="text-sm">sin precio en la lista</span> : <>Tu Clásica {$(f.actual)}<M t={textoMargen(f.base, f.actual) || " (sin costo en dólares: no se puede calcular la ganancia)"} /></>}
          </div>
        ))}
        <div className="text-xs text-[#5C6B76]">{s.filas[0]?.motivo.includes("no se leyeron") ? `Sin referencia: ${s.filas[0].motivo}.` : "Sin referencia: ninguna seguida activa con precio leído en los últimos días (sin las excluidas ni las internacionales)."}</div>
      </div>
    );
  }
  const varias = s.filas.length > 1;
  // Para la referencia y el objetivo, el costo de la variación principal.
  const b0 = s.filas[0]?.base ?? null;
  return (
    <div className="grid gap-1">
      {titulo && <b className="text-xs">{titulo}</b>}
      <div className="text-xs text-[#5C6B76]">
        {s.referencia ? <>Referencia: <b className="text-[#1A2A36]">{s.referencia.nombre}</b> a <b className="text-[#1A2A36]">{$(s.referencia.precio!)}</b><M t={textoMargen(b0, s.referencia.precio)} />
          {prendida && s.objetivo != null && <> · objetivo de la regla {$(s.objetivo)}<M t={textoMargen(b0, s.objetivo)} /></>}</>
          : <>Ninguna seguida activa: la Clásica sube al techo (si está más arriba, no se toca).</>}
      </div>
      {s.filas.map((f) => {
        if (f.actual == null) return <div key={f.sku} className="text-sm">{varias && <span className="font-mono mr-2">{f.sku}</span>}sin precio en la lista</div>;
        if (!prendida) {
          // Apagada: cuánto estás arriba o abajo de la referencia. «Igual» sólo si es el mismo precio (Fer, 22/10: $ 1 de
          // diferencia también se dice, en pesos).
          const dif = Math.round(f.actual - s.referencia!.precio!), d = (dif / s.referencia!.precio!) * 100;
          return (
            <div key={f.sku} className="text-lg leading-snug">
              {varias && <span className="font-mono text-sm mr-2">{f.sku}</span>}
              Tu Clásica {$(f.actual)}<M t={textoMargen(f.base, f.actual)} />:{" "}
              {dif === 0 ? <b>igual que la referencia</b>
                : <b className={d > 0 ? ROJO : VERDE}>{$(Math.abs(dif))} {d > 0 ? "más arriba" : "más abajo"} ({Math.abs(d) < 0.1 ? "menos de 0,1 %" : pct(d)})</b>}
            </div>
          );
        }
        if (f.nuevo == null) {
          return (
            <div key={f.sku} className="text-lg leading-snug">
              {varias && <span className="font-mono text-sm mr-2">{f.sku}</span>}
              Se queda en {$(f.actual)}<M t={textoMargen(f.base, f.actual)} /> <span className="text-sm text-[#5C6B76]">({f.motivo})</span>
            </div>
          );
        }
        const d = f.nuevo - f.actual;
        return (
          <div key={f.sku} className="text-lg leading-snug">
            {varias && <span className="font-mono text-sm mr-2">{f.sku}</span>}
            {$(f.actual)}<M t={textoMargen(f.base, f.actual)} /> → <b className={d > 0 ? VERDE : ROJO}>{$(f.nuevo)}</b><M t={textoMargen(f.base, f.nuevo)} />{" "}
            <span className={`text-sm font-semibold ${d > 0 ? VERDE : ROJO}`}>{d > 0 ? "▲ sube" : "▼ baja"} {$(Math.abs(d))} ({pct((d / f.actual) * 100)})</span>
            {f.motivo && <span className="text-sm text-[#5C6B76]"> · {f.motivo}</span>}
          </div>
        );
      })}
    </div>
  );
}
