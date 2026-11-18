import { useCallback, useEffect, useState } from "react";
import { recordar, recuerdo } from "../../sesion";
import { api } from "../../api";
import { monto } from "../../util";

// Traduce un pedido tal como lo devuelve el backend a lo que se muestra.
export function estadoPedido(p) {
  switch (p?.estado) {
    case "Publicada":
      return p.retirado_en ? "vencido" : "buscando";
    case "Reclamada":
      return "reclamado";
    case "Aceptada":
    case "En ejecucion": // estado viejo de los pedidos con Zelle ya pagados (hoy siguen "Aceptada")
      return "aceptado";
    case "Terminada":
      return "cerrado";
    case "Cancelada":
      return "cancelado";
    default:
      return "buscando";
  }
}

export const CHIP_CLIENTE = {
  buscando: ["Buscando comprador", "ambar"],
  reclamado: ["Aprueba", "indigo"],
  aceptado: ["En curso", "menta"],
  cerrado: ["Terminado", "menta"],
  cancelado: ["Cancelado", "rojo"],
  vencido: ["Pasó la hora", "rojo"],
};

export const FINALES = ["cerrado", "cancelado"];

/** Renglones del pedido con nombres simples. */
export function productosDe(p) {
  return [...(p?.detalle_pedido || [])]
    .sort((a, b) => a.orden - b.orden)
    .map((d) => ({
      orden: d.orden,
      nombre: d.catalogo_productos?.texto_original || d.nombre || `Producto ${d.orden}`,
      detalle: d.detalle_texto || "",
      lugar: d.catalogo_lugares?.texto_original || "",
      cantidad: Number(d.cantidad) || 0,
      tope: Number(d.precio_maximo) || 0,
      comprado: !!d.comprado,
      precioReal: d.precio_real != null ? Number(d.precio_real) : null,
      gpsLat: d.gps_lat,
      gpsLng: d.gps_lng,
    }));
}

export function topeTotal(productos) {
  return productos.reduce((s, x) => s + x.cantidad * x.tope, 0);
}

export function gastado(productos) {
  return productos.filter((x) => x.comprado).reduce((s, x) => s + x.cantidad * (x.precioReal || 0), 0);
}

/**
 * "Borrar historial" (igual que la app): los pedidos terminados que el usuario quita se recuerdan
 * EN ESTE NAVEGADOR y no vuelven con el sondeo. Si uno revive (lo reabren, lo vuelve a tomar),
 * se deja de ocultar solo. No borra nada en el servidor.
 */
export function useOcultos(clave, idsActivos) {
  const [ocultos, setOcultos] = useState(() => new Set(recuerdo(clave, [])));
  const firmaActivos = idsActivos.join(",");
  useEffect(() => {
    const revividos = idsActivos.filter((id) => ocultos.has(id));
    if (revividos.length === 0) return;
    const nuevo = new Set(ocultos);
    revividos.forEach((id) => nuevo.delete(id));
    recordar(clave, [...nuevo]);
    setOcultos(nuevo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firmaActivos, clave]);
  const ocultar = useCallback(
    (ids) => {
      setOcultos((prev) => {
        const nuevo = new Set([...prev, ...ids]);
        recordar(clave, [...nuevo]);
        return nuevo;
      });
    },
    [clave]
  );
  return { ocultos, ocultar };
}

/**
 * Huella de los productos de un pedido tal como vienen en la lista que se refresca sola (cada 15 s).
 * Subir un tope o marcar un producto NO cambia la "version" del pedido, asi que el detalle se vuelve
 * a pedir cuando cambia esta huella (cantidad, tope, comprado, precio real), no solo la version.
 */
export function huellaProductos(p) {
  return JSON.stringify(
    [...(p?.detalle_pedido || [])]
      .sort((a, b) => a.orden - b.orden)
      .map((d) => [d.orden, d.cantidad, d.precio_maximo, d.comprado, d.precio_real])
  );
}


/*
 * COMPRADOR EXTRANJERO: piensa en dolares. Se le muestran los montos en USD y, al lado, el equivalente
 * en CUP (que es en lo que trabaja el comprador en Cuba y como se guarda todo). Tasa: la que quedo
 * guardada en el pedido el dia que se creo; si no tiene (o en el formulario), la de referencia de hoy.
 */
export const esExtranjero = (sesion) => sesion?.usuario?.rolVisual === "Comprador extranjero";

let tasaCache = null;
/** { tasa, fee } de hoy (CUP por 1 USD y % de comision Zelle), o null mientras carga / si no hay. */
export function useTasa() {
  const [t, setT] = useState(tasaCache);
  useEffect(() => {
    if (tasaCache) return;
    let vivo = true;
    api
      .tasa()
      .then((r) => {
        if (r.ok && Number(r.tasaCambio) > 0) {
          tasaCache = { tasa: Number(r.tasaCambio), fee: Number(r.feeRemesaPorcentaje) || 0 };
          if (vivo) setT(tasaCache);
        }
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, []);
  return t;
}

export const usd = (cup, tasa) => (tasa > 0 ? Number(cup || 0) / tasa : null);
export const montoUsd = (n) => `$${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** "$12.50 USD · 5 000 CUP" para el extranjero; "5 000 CUP" para los demas (o si no hay tasa). */
export function textoDinero(cup, tasa, { conCup = true } = {}) {
  const u = usd(cup, tasa);
  if (u == null) return `${monto(cup)} CUP`;
  return conCup ? `${montoUsd(u)} USD · ${monto(cup)} CUP` : `${montoUsd(u)} USD`;
}

/**
 * Lo que necesita una pantalla del cliente para mostrar dinero: si es extranjero (y hay tasa), USD primero y
 * CUP al lado; si no, CUP como siempre. `tasaPedido` = la tasa guardada en el pedido (manda sobre la de hoy).
 */
export function useDinero(sesion, tasaPedido) {
  const hoy = useTasa();
  const extranjero = esExtranjero(sesion);
  const tasa = extranjero ? Number(tasaPedido) > 0 ? Number(tasaPedido) : hoy?.tasa || 0 : 0;
  return {
    extranjero,
    tasa,
    enUsd: tasa > 0,
    /** "$12.50 USD · 5 000 CUP" (extranjero) o "5 000 CUP". */
    texto: (cup) => textoDinero(cup, tasa),
    /** Solo el principal: "$12.50" (extranjero) o "5 000" (sin moneda: para tablas). */
    corto: (cup) => (tasa > 0 ? montoUsd(usd(cup, tasa)) : monto(cup)),
    /** El equivalente en CUP como texto chico ("≈ 5 000 CUP"), o null si no es extranjero. */
    equivalenteCup: (cup) => (tasa > 0 ? `≈ ${monto(cup)} CUP` : null),
    moneda: tasa > 0 ? "USD" : "CUP",
  };
}

