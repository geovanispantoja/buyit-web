import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, textoDeError } from "../../api";
import { useApp } from "../../contexto";
import { BarraTitulo } from "../../componentes/Cabecera";
import { CampoMunicipio, Segmentado } from "../../componentes/piezas";
import { monto } from "../../util";
import { ElegirPreferido, VitrinaVendedor } from "./Vitrinas";
import { montoUsd, usd, useDinero } from "./comun";

const filaVacia = () => ({ nombre: "", cantidad: "1", tope: "", detalle: "", lugar: "" });

function Cantidad({ valor, onCambio }) {
  const ajustar = (d) => {
    const n = Math.max(1, (parseFloat(valor) || 0) + d);
    onCambio(String(Number.isInteger(n) ? n : n.toFixed(2)));
  };
  return (
    <div className="stepper">
      <button type="button" aria-label="Menos" onClick={() => ajustar(-1)}>−</button>
      <input inputMode="decimal" aria-label="Cantidad" value={valor} onChange={(e) => onCambio(e.target.value.replace(",", "."))} />
      <button type="button" aria-label="Más" onClick={() => ajustar(1)}>+</button>
    </div>
  );
}

export default function NuevoPedido() {
  const { sesion, avisar } = useApp();
  const navegar = useNavigate();
  const esCubano = sesion.usuario.rolVisual === "Comprador cubano";

  const enTres = new Date(Date.now() + 3 * 3600 * 1000); // como la app: "ahora + 3 horas"
  const [alias, setAlias] = useState("");
  const [telDestinatario, setTelDestinatario] = useState("");
  const [direccion, setDireccion] = useState("");
  const [municipioId, setMunicipioId] = useState(null);
  const [categoriaIds, setCategoriaIds] = useState([]); // vacia = "Sin categoría" (le llega a todos)
  const [hora, setHora] = useState(`${String(enTres.getHours()).padStart(2, "0")}:${String(enTres.getMinutes()).padStart(2, "0")}`);
  const [fecha, setFecha] = useState(
    `${enTres.getFullYear()}-${String(enTres.getMonth() + 1).padStart(2, "0")}-${String(enTres.getDate()).padStart(2, "0")}`
  );
  const [formaPago, setFormaPago] = useState("presencial");
  const [preferido, setPreferido] = useState(null);
  const [verPreferidos, setVerPreferidos] = useState(false);
  const [verVitrina, setVerVitrina] = useState(false);
  const [productos, setProductos] = useState([filaVacia()]);
  const [abierta, setAbierta] = useState(0);
  const [categorias, setCategorias] = useState([]);
  const [catalogo, setCatalogo] = useState({ productos: [], lugares: [] });
  const [enZona, setEnZona] = useState(null);
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    api.categorias().then((r) => setCategorias(r.categorias || [])).catch(() => {});
    // Por separado: si una de las dos listas falla, la otra igual llega.
    api.productosCatalogo().then((r) => setCatalogo((c) => ({ ...c, productos: r.productos || [] }))).catch(() => {});
    api.lugaresCatalogo().then((r) => setCatalogo((c) => ({ ...c, lugares: r.lugares || [] }))).catch(() => {});
  }, []);

  useEffect(() => {
    setEnZona(null);
    if (municipioId) api.compradoresEnServicio(municipioId, categoriaIds).then((r) => setEnZona(r.cantidad)).catch(() => {});
  }, [municipioId, categoriaIds]);

  // Extranjero: escribe y ve los topes en USD (se guardan en CUP con la tasa de hoy, que es en lo que compra
  // el comprador en Cuba). Si no hay tasa configurada, todo sigue en CUP.
  const dinero = useDinero(sesion);
  const tope = useMemo(
    () => productos.reduce((s, p) => s + (parseFloat(p.cantidad) || 0) * (parseFloat(p.tope) || 0), 0),
    [productos]
  );

  const cambiarFila = (i, cambios) => setProductos((ps) => ps.map((p, j) => (j === i ? { ...p, ...cambios } : p)));

  async function elegirContacto() {
    try {
      const [c] = await navigator.contacts.select(["tel"], { multiple: false });
      if (c?.tel?.[0]) setTelDestinatario(c.tel[0].replace(/[^\d+]/g, ""));
    } catch {
      /* cancelado */
    }
  }

  async function enviar() {
    setError(null);
    if (!alias.trim() || !direccion.trim() || !hora || !fecha) return setError("Falta el alias, la dirección, la hora o la fecha.");
    const cuando = new Date(`${fecha}T${hora}`);
    if (!(cuando.getTime() > Date.now())) return setError("La hora y fecha de entrega no pueden ser en el pasado.");
    if (!municipioId) return setError("Falta el municipio de entrega.");
    if (productos.some((p) => !p.nombre.trim() || !p.cantidad || !p.tope)) return setError("Cada producto necesita al menos qué es, cantidad y precio tope.");
    if (productos.some((p) => !(parseFloat(p.cantidad) > 0) || !(parseFloat(p.tope) > 0))) return setError("La cantidad y el precio tope tienen que ser números mayores que cero.");

    const [a, m, d] = fecha.split("-");
    setEnviando(true);
    try {
      await api.crearPedido({
        destinatarioNombre: alias.trim(),
        destinatarioTelefono: telDestinatario.trim(),
        categoriaId: categoriaIds[0] || undefined, // backends viejos
        categoriaIds: categoriaIds.length ? categoriaIds : undefined,
        direccion: direccion.trim(),
        horaEntrega: hora,
        fechaEntrega: `${d}/${m}/${a}`,
        formaPago: esCubano ? "presencial" : formaPago,
        municipioId,
        compradorPreferidoId: preferido?.usuario_id,
        productos: productos.map((p) => ({
          idOTexto: p.nombre.trim(),
          cantidad: p.cantidad,
          precioMaximo: p.tope,
          detalle: p.detalle.trim(),
          lugarIdOTexto: p.lugar.trim(),
        })),
      });
      avisar("Pedido enviado. Te avisamos cuando alguien lo tome.");
      navegar("/compras", { replace: true });
    } catch (e) {
      setError(textoDeError(e));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="app">
      <BarraTitulo titulo="Nuevo pedido" />

      <div className="contenido">
        <section className="tarjeta">
          <span className="seccion" style={{ padding: 0 }}>Para quién</span>
          <label className="campo">
            Alias del destinatario
            <input value={alias} maxLength={20} onChange={(e) => setAlias(e.target.value)} placeholder="Ej.: víveres para Adda" />
            <span className="ayuda">Apodo corto de quien recibe (máx. 20 letras).</span>
          </label>
          <div className="fila arriba">
            <label className="campo crece">
              Teléfono de contacto (opcional)
              <input inputMode="tel" value={telDestinatario} onChange={(e) => setTelDestinatario(e.target.value)} />
            </label>
            {"contacts" in navigator && (
              <button type="button" className="btn chico" style={{ marginTop: 22, height: 48, background: "var(--indigo-suave)" }} onClick={elegirContacto} aria-label="Elegir de mis contactos">
                Contactos
              </button>
            )}
          </div>
          <label className="campo">
            Dirección de entrega
            <input value={direccion} onChange={(e) => setDireccion(e.target.value)} />
          </label>
          <CampoMunicipio etiqueta="Municipio de entrega" valor={municipioId} onCambio={setMunicipioId} />
          {enZona !== null && (
            <span className={`fila texto-chico negrita ${enZona === 0 ? "ambar" : "menta"}`} style={{ gap: 6 }}>
              <span className={`punto ${enZona === 0 ? "ambar" : ""}`} />
              {enZona === 0 ? "Ahora mismo no hay compradores en servicio en esa zona/categoría." : `${enZona} comprador${enZona === 1 ? "" : "es"} en servicio ahora mismo en esa zona/categoría.`}
            </span>
          )}
        </section>

        <section className="tarjeta">
          <span className="seccion" style={{ padding: 0 }}>Categoría (opcional)</span>
          <span className="sub">Le dice al comprador qué tipo de pedido es. Puedes marcar varias; si es de todo un poco, déjalo en «Sin categoría».</span>
          <SelectorCategorias categorias={categorias} elegidas={categoriaIds} onCambio={setCategoriaIds} />
        </section>

        <section className="tarjeta">
          <span className="seccion" style={{ padding: 0 }}>Cuándo y cómo pagas</span>
          <div className="rejilla-2">
            <label className="caja-valor">
              <span>Hora</span>
              <input type="time" value={hora} onChange={(e) => setHora(e.target.value)} />
            </label>
            <label className="caja-valor">
              <span>Fecha</span>
              <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </label>
          </div>
          {!esCubano && (
            <>
              <Segmentado opciones={[["presencial", "Presencial"], ["digital", "Digital (Zelle)"]]} valor={formaPago} onCambio={setFormaPago} />
              {formaPago === "digital" && (
                <span className="sub">Pagas por Zelle a la familia del comprador antes de que empiece a comprar. Te llega su contacto en cuanto alguien acepte.</span>
              )}
            </>
          )}
          <button className="caja-valor" style={{ textAlign: "left", cursor: "pointer", background: "var(--fondo)", border: "none" }} onClick={() => setVerPreferidos(true)}>
            <span>Comprador preferido (opcional)</span>
            <strong style={{ fontSize: 15 }}>{preferido ? preferido.nombre : "Ninguno — lo ve todo el mercado"}</strong>
          </button>
          {preferido && (
            <div className="fila">
              {preferido.productos_vitrina > 0 && (
                <button className="btn chico" onClick={() => setVerVitrina(true)}>Ver vitrina ({preferido.productos_vitrina})</button>
              )}
              <button className="btn texto" onClick={() => setPreferido(null)}>Quitar preferencia</button>
            </div>
          )}
        </section>

        <div className="fila entre" style={{ padding: "4px 4px 0" }}>
          <span className="seccion" style={{ padding: 0 }}>Productos · {productos.length}</span>
        </div>

        {productos.map((p, i) =>
          i !== abierta && p.nombre.trim() ? (
            <button key={i} className="tarjeta tocable" style={{ textAlign: "left", border: "none" }} onClick={() => setAbierta(i)}>
              <div className="fila">
                <div className="columna crece" style={{ gap: 0 }}>
                  <span className="titulo">{p.nombre}</span>
                  <span className="sub">
                    {p.cantidad || "?"} × tope {p.tope ? dinero.texto(p.tope) : "?"}{p.detalle ? ` · ${p.detalle}` : ""}
                  </span>
                </div>
                <span className="texto-chico negrita" style={{ color: "var(--indigo)" }}>Editar</span>
              </div>
            </button>
          ) : (
            <section key={i} className="tarjeta borde-indigo">
              <div className="fila entre">
                <span className="texto-chico negrita gris">Producto {i + 1}</span>
                {productos.length > 1 && (
                  <button
                    className="boton-redondo"
                    style={{ width: 36, height: 36, background: "var(--rojo-suave)", color: "var(--rojo)", fontSize: 14 }}
                    aria-label="Quitar producto"
                    onClick={() => {
                      setProductos((ps) => ps.filter((_, j) => j !== i));
                      setAbierta(0);
                    }}
                  >
                    ✕
                  </button>
                )}
              </div>
              <label className="campo">
                Qué es
                <Autocompletar valor={p.nombre} opciones={catalogo.productos} onCambio={(v) => cambiarFila(i, { nombre: v })} />
              </label>
              <div className="fila arriba">
                <div className="campo">
                  Cantidad
                  <Cantidad valor={p.cantidad} onCambio={(v) => cambiarFila(i, { cantidad: v })} />
                </div>
                {dinero.enUsd ? (
                  <label className="campo crece">
                    Precio tope c/u (USD)
                    <input
                      inputMode="decimal"
                      value={p.topeUsd ?? (p.tope ? (Number(p.tope) / dinero.tasa).toFixed(2) : "")}
                      onChange={(e) => {
                        const txt = e.target.value.replace(",", ".");
                        const n = parseFloat(txt);
                        cambiarFila(i, { topeUsd: txt, tope: n > 0 ? String(Math.round(n * dinero.tasa)) : "" });
                      }}
                    />
                    <span className="ayuda">{p.tope ? dinero.equivalenteCup(p.tope) : `1 USD = ${dinero.tasa} CUP`}</span>
                  </label>
                ) : (
                  <label className="campo crece">
                    Precio tope c/u (CUP)
                    <input inputMode="decimal" value={p.tope} onChange={(e) => cambiarFila(i, { tope: e.target.value.replace(",", ".") })} />
                  </label>
                )}
              </div>
              <label className="campo">
                Detalle (opcional): marca, tamaño…
                <input value={p.detalle} onChange={(e) => cambiarFila(i, { detalle: e.target.value })} />
              </label>
              <label className="campo">
                Dónde comprarlo (opcional)
                <Autocompletar valor={p.lugar} opciones={catalogo.lugares} onCambio={(v) => cambiarFila(i, { lugar: v })} />
              </label>
            </section>
          )
        )}

        <button
          className="btn punteado ancho"
          onClick={() => {
            setProductos((ps) => [...ps, filaVacia()]);
            setAbierta(productos.length);
          }}
        >
          + Agregar producto
        </button>

        {error && <div className="error">{error}</div>}
      </div>

      <div className="pie-fijo">
        <div className="columna" style={{ gap: 0 }}>
          <span className="sub negrita">Tope total</span>
          {dinero.enUsd ? (
            <>
              <span style={{ fontSize: 18, fontWeight: 800 }}>{montoUsd(usd(tope, dinero.tasa))} USD</span>
              <span className="sub">{dinero.equivalenteCup(tope)}</span>
            </>
          ) : (
            <span style={{ fontSize: 18, fontWeight: 800 }}>{monto(tope)} CUP</span>
          )}
        </div>
        <button className="btn primario crece" disabled={enviando} onClick={enviar}>
          {enviando ? "Enviando…" : "Enviar pedido"}
        </button>
      </div>

      {verPreferidos && <ElegirPreferido municipioId={municipioId} onElegir={setPreferido} onCerrar={() => setVerPreferidos(false)} />}
      {verVitrina && preferido && (
        <VitrinaVendedor
          vendedorId={preferido.usuario_id}
          vendedorNombre={preferido.nombre}
          onCerrar={() => setVerVitrina(false)}
          onAnadir={(prod) =>
            setProductos((ps) => {
              const fila = { ...filaVacia(), ...prod };
              const vacia = ps.findIndex((x) => !x.nombre.trim() && !x.tope);
              if (vacia >= 0) return ps.map((x, j) => (j === vacia ? fila : x));
              return [...ps, fila];
            })
          }
        />
      )}
    </div>
  );
}

const MAX_CATEGORIAS = 6;

/**
 * Combo de categorias con seleccion multiple (igual que la app). La primera opcion, "Sin categoría", es la
 * implicita: sin nada marcado el pedido le llega a todos. Marcar una categoria quita "Sin categoría" y
 * marcar "Sin categoría" limpia las demas. La lista no se cierra al marcar, para elegir varias seguidas.
 */
function SelectorCategorias({ categorias, elegidas, onCambio }) {
  const [abierto, setAbierto] = useState(false);
  const caja = useRef(null);
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e) => caja.current && !caja.current.contains(e.target) && setAbierto(false);
    document.addEventListener("pointerdown", fuera);
    return () => document.removeEventListener("pointerdown", fuera);
  }, [abierto]);

  const nombres = elegidas.map((id) => categorias.find((c) => c.id === id)?.texto_original).filter(Boolean);
  const alternar = (id) =>
    onCambio(elegidas.includes(id) ? elegidas.filter((x) => x !== id) : elegidas.length >= MAX_CATEGORIAS ? elegidas : [...elegidas, id]);

  const fila = { display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", cursor: "pointer", fontSize: 15 };
  return (
    <div ref={caja} style={{ position: "relative" }}>
      <button
        type="button"
        onClick={() => setAbierto((a) => !a)}
        disabled={categorias.length === 0}
        style={{
          width: "100%", minHeight: 52, display: "flex", alignItems: "center", gap: 8, padding: "10px 14px",
          borderRadius: 14, border: `1.5px solid ${abierto ? "var(--indigo)" : "var(--linea)"}`, background: "var(--superficie)",
          color: nombres.length ? "var(--tinta)" : "var(--gris)", fontWeight: 600, fontSize: 15, textAlign: "left", cursor: "pointer",
        }}
      >
        <span style={{ flex: 1, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
          {categorias.length === 0 ? "(sin categorías todavía)" : nombres.length ? nombres.join(", ") : "Sin categoría"}
        </span>
        {nombres.length > 1 && (
          <span style={{ background: "var(--indigo)", color: "#fff", borderRadius: 999, padding: "1px 8px", fontSize: 12, fontWeight: 700 }}>{nombres.length}</span>
        )}
        <span style={{ color: "var(--gris)", fontSize: 18 }}>{abierto ? "▴" : "▾"}</span>
      </button>
      {abierto && (
        <div
          role="listbox"
          aria-multiselectable="true"
          style={{
            position: "absolute", zIndex: 30, left: 0, right: 0, top: "calc(100% + 4px)", maxHeight: 360, overflowY: "auto",
            background: "var(--superficie)", border: "1px solid var(--linea)", borderRadius: 14, boxShadow: "0 10px 30px rgba(0,0,0,.18)",
          }}
        >
          <label style={{ ...fila, borderBottom: "1px solid var(--linea-suave)" }}>
            <input type="checkbox" checked={elegidas.length === 0} onChange={() => onCambio([])} />
            <span style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontWeight: elegidas.length === 0 ? 700 : 500 }}>Sin categoría</span>
              <span className="texto-chico gris">Le llega a todos los compradores</span>
            </span>
          </label>
          {categorias.map((c) => {
            const marcada = elegidas.includes(c.id);
            return (
              <label key={c.id} style={fila}>
                <input type="checkbox" checked={marcada} onChange={() => alternar(c.id)} />
                <span style={{ fontWeight: marcada ? 700 : 500 }}>{c.texto_original}</span>
              </label>
            );
          })}
          <div style={{ display: "flex", justifyContent: "flex-end", padding: 8, borderTop: "1px solid var(--linea-suave)", position: "sticky", bottom: 0, background: "var(--superficie)" }}>
            <button type="button" className="btn" onClick={() => setAbierto(false)} style={{ padding: "8px 18px" }}>
              Listo
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Sin tildes ni mayusculas, para buscar "mani" y encontrar "Maní". */
const normalizar = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/**
 * Campo de texto con sugerencias del catalogo en una lista propia debajo (antes era un <datalist>, que en
 * iPhone y en varios Android casi no se ve). Se puede escribir algo que no este en la lista.
 */
function Autocompletar({ valor, opciones, onCambio }) {
  const [abierto, setAbierto] = useState(false);
  const buscado = normalizar(valor);
  const sugerencias = useMemo(() => {
    if (!buscado) return [];
    const empiezan = [];
    const contienen = [];
    for (const o of opciones) {
      const t = normalizar(o.texto_original);
      if (t === buscado) continue;
      if (t.startsWith(buscado)) empiezan.push(o);
      else if (t.includes(buscado)) contienen.push(o);
      if (empiezan.length >= 8) break;
    }
    return [...empiezan, ...contienen].slice(0, 8);
  }, [buscado, opciones]);

  return (
    <div style={{ position: "relative" }}>
      <input
        value={valor}
        autoComplete="off"
        onChange={(e) => {
          onCambio(e.target.value);
          setAbierto(true);
        }}
        onFocus={() => setAbierto(true)}
        // Se cierra un poco despues, para que el toque en una sugerencia llegue antes.
        onBlur={() => setTimeout(() => setAbierto(false), 150)}
      />
      {abierto && sugerencias.length > 0 && (
        <div
          role="listbox"
          style={{
            position: "absolute", zIndex: 30, left: 0, right: 0, top: "calc(100% + 4px)", maxHeight: 260, overflowY: "auto",
            background: "var(--superficie)", border: "1px solid var(--linea)", borderRadius: 12, boxShadow: "0 10px 30px rgba(0,0,0,.18)",
          }}
        >
          {sugerencias.map((o) => (
            <button
              key={o.id}
              type="button"
              role="option"
              // onMouseDown (y no onClick) para que se elija antes de que el campo pierda el foco.
              onMouseDown={(e) => {
                e.preventDefault();
                onCambio(o.texto_original);
                setAbierto(false);
              }}
              onClick={() => {
                onCambio(o.texto_original);
                setAbierto(false);
              }}
              style={{
                display: "block", width: "100%", textAlign: "left", padding: "10px 14px", fontSize: 15,
                background: "none", border: "none", borderBottom: "1px solid var(--linea-suave)", color: "var(--tinta)", cursor: "pointer",
              }}
            >
              {o.texto_original}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

