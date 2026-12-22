// Guía y ayuda: cómo usar la app, costos, impuestos, buenas prácticas, glosario, preguntas y fuentes.
import { state, compute } from "../core/model.js";
import { esc } from "../lib/format.js";
import { setHTML, icon } from "../lib/dom.js";
import { brokerCards } from "./shared.js";

const SECTIONS = [
  ["uso", "Cómo usar Compuesto"],
  ["por-que", "Por qué no Yahoo o Google Finance"],
  ["apps", "Qué app usar"],
  ["costos", "Cuánto se va en costos"],
  ["impuestos", "Impuestos en Colombia"],
  ["practicas", "Buenas prácticas"],
  ["glosario", "Glosario"],
  ["faq", "Preguntas frecuentes"],
  ["fuentes", "Fuentes de datos y seguridad"],
];

export function mount(el) {
  el.innerHTML = `<div class="guide">
    <nav class="toc card" aria-label="Contenido"><h2>Contenido</h2><ol>${SECTIONS.map(([id, t]) => `<li><a href="#aprende" data-goto="g-${id}">${t}</a></li>`).join("")}</ol></nav>
    <div class="prose" id="ap-body"></div></div>`;
  el.addEventListener("click", e => {
    const a = e.target.closest("[data-goto]"); if (!a) return;
    e.preventDefault();
    document.getElementById(a.dataset.goto)?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

export function render() {
  const d = state.data, R = compute();
  setHTML("#ap-body", `
  <section class="card" id="g-uso"><h2>${icon("info")} Cómo usar Compuesto</h2>
    <ol>
      <li><b>Mando.</b> Tu tablero: cuánto debes, la Fiducuenta, el Mutuo, lo invertido y si vas a tiempo o tarde frente al plan.</li>
      <li><b>Mes a mes.</b> Cada quincena tacha lo que ya hiciste. Si pagaste otro monto, toca la cifra y escribe la real. Si la nómina llegó distinta, corrige la colilla. Si sobra o falta plata, elige a dónde fue. Todo se recalcula solo.</li>
      <li><b>¿Te llegó otro monto?</b> En cada nómina, prima o bono de «Mes a mes» escribe lo que de verdad llegó. Mientras escribes, todo se recalcula. <b>Si es más</b>, te dice cuánto a qué deuda, cuánto al fondo y cuánto para ti (tu regla 50/20/30), y compara las otras opciones: cuándo sales de deudas y cuánto interés ahorras. <b>Si es menos</b>, recorta solo lo que se puede mover y ajusta los meses siguientes; lo obligatorio no se toca. Tú aceptas o eliges otra opción.</li>
      <li><b>Otros ajustes automáticos.</b> Si pagas más de lo planeado en algo, sale de tu «para ti» de ese mes o del siguiente. Si guardaste menos para un pago, completa ese pago. Si una deuda termina antes, lo que iba para ella pasa a la siguiente. Lo que escribes a mano o ya tachaste no se cambia.</li>
      <li><b>Saldos del banco.</b> Al cierre del mes, en «Así cierras», puedes escribir el saldo real de cada crédito y de la Fiducuenta. Es lo más exacto.</li>
      <li><b>Deudas.</b> Cuándo muere cada crédito, comparado con el plan. Si te cambian la tasa, regístrala ahí.</li>
      <li><b>Bolsas y tu 20 %.</b> Tu 20 % se reparte: primero Mutuo, luego el fondo de emergencias y lo que sobra se invierte. Ahí eliges qué parte de lo que sobra va a inversión.</li>
      <li><b>Invertir.</b> Cuando el plan lo diga, en «Comprar y retirar» ves cuánto comprar y los costos. En «Portafolio», cuánto vale y cuánto has ganado.</li>
    </ol>
    <p class="note">Usa el botón del ojo (arriba a la derecha) para ocultar las cifras si alguien mira tu pantalla.</p>
  </section>

  <section class="card" id="g-por-que"><h2>Por qué no Yahoo o Google Finance</h2>
    <p>Ellos muestran precios. Compuesto te dice qué hacer con tu dinero y te ayuda a no abandonar el plan.</p>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th scope="col"></th><th scope="col">Compuesto</th><th scope="col">Yahoo / Google Finance</th></tr></thead><tbody>
      <tr><th scope="row">Qué comprar este mes y cuánto</th><td><span class="badge pos">Sí</span> monto exacto en fracciones</td><td><span class="badge">No</span></td></tr>
      <tr><th scope="row">Resultados en pesos después de costos e impuestos</th><td><span class="badge pos">Sí</span></td><td><span class="badge">No</span> en dólares y antes de costos</td></tr>
      <tr><th scope="row">Rentabilidad real según tus fechas (TIR)</th><td><span class="badge pos">Sí</span></td><td><span class="badge">Parcial</span></td></tr>
      <tr><th scope="row">Ganancia por acciones vs. por el dólar</th><td><span class="badge pos">Sí</span></td><td><span class="badge">No</span></td></tr>
      <tr><th scope="row">Cálculo de un retiro con impuestos por antigüedad</th><td><span class="badge pos">Sí</span></td><td><span class="badge">No</span></td></tr>
      <tr><th scope="row">Plan de deudas mes a mes y fecha de inicio</th><td><span class="badge pos">Sí</span></td><td><span class="badge">No</span></td></tr>
      <tr><th scope="row">Privacidad</th><td><span class="badge pos">Sí</span> sin cuenta ni anuncios; lo que registras se queda en este equipo (el plan base sí está publicado con el sitio)</td><td><span class="badge">No</span> cuenta, publicidad y seguimiento</td></tr>
      <tr><th scope="row">Precio al segundo y noticias</th><td><span class="badge">No</span> cierre diario</td><td><span class="badge pos">Sí</span> ahí son mejores</td></tr>
    </tbody></table></div>
    <p class="note">Para un plan de varios años, mirar el precio cada minuto no ayuda: suele llevar a malas decisiones.</p>
  </section>

  <section class="card" id="g-apps"><h2>Qué app usar</h2>
    <p>Depende de cuánto aportas: con montos pequeños pesan los cobros fijos; con montos grandes pesa la solidez. Este es el ranking para tu plan actual:</p>
    ${R ? brokerCards(R, false) : ""}
    <h3>Cómo abrir la cuenta con seguridad</h3>
    <ol>
      <li>Descarga la app solo desde App Store o Google Play, o escribe tú mismo la dirección. Nunca desde enlaces de anuncios, correos o mensajes.</li>
      <li>Activa la verificación en dos pasos.</li>
      <li>Firma el formulario W-8BEN si la app lo pide: certifica que no eres residente de EE. UU.</li>
      <li>Antes de depositar, confirma que tenga BRK-B, que permita comprar fracciones por monto y cuánto cobra por cambiar pesos a dólares.</li>
    </ol>
    <p class="note">Compuesto nunca te pedirá usuario, clave ni datos bancarios. Si una página que se parezca a esta lo hace, es un fraude.</p>
  </section>

  <section class="card" id="g-costos"><h2>Cuánto se va en costos</h2>
    <ul>
      <li><b>Cambio de pesos a dólares.</b> La app te vende el dólar un poco más caro que la tasa de referencia (0,5 a 1,5 %). Con montos pequeños es el costo que más pesa.</li>
      <li><b>Depósito o giro.</b> Algunas cobran un mínimo por depósito (Hapi ≈ US$2) o exigen giro internacional (IBKR ≈ US$25). Con 120.000 pesos al mes, US$2 por depósito ya es cerca del 6 %.</li>
      <li><b>Comisión de compra.</b> De 0 % (XTB) a 0,2 % (Trii), o un cargo fijo por orden (Hapi US$0,15). Con poco dinero conviene una sola acción (BRK-B) y no cinco.</li>
      <li><b>Al vender y retirar.</b> Comisión de venta (Trii 0,2 %), otra vez el cambio de moneda (ahora de dólares a pesos), en algunas apps un cobro por retiro y, según el caso, el 4x1000.</li>
      <li><b>4x1000 (GMF).</b> Marca tu cuenta de ahorros principal como exenta en tu banco (cubre hasta 350 UVT al mes) para que depositar a la app no te cueste ese 0,4 %.</li>
      <li><b>Suscripciones «Pro».</b> Solo convienen si mueves millones cada mes. Con aportes pequeños, la comisión normal es mucho más barata.</li>
    </ul>
    <p>En <b>Operar</b> ves este desglose exacto antes de cada compra o venta, con el punto de equilibrio: cuánto tiene que subir la acción para recuperar los costos.</p>
  </section>

  <section class="card" id="g-impuestos"><h2>Impuestos en Colombia</h2>
    <ul>
      <li><b>Dividendos.</b> EE. UU. retiene el 30 % de los dividendos a residentes en Colombia (no hay tratado tributario entre los dos países). BRK-B no paga dividendos.</li>
      <li><b>Venta con 2 años o más.</b> La ganancia en pesos es ganancia ocasional: 15 %.</li>
      <li><b>Venta con menos de 2 años.</b> La ganancia se suma a tu renta ordinaria y paga tu tarifa marginal (puede ser bastante más que 15 %). Por eso Compuesto vende primero lo más antiguo (FIFO) y te muestra qué parte es de cada tipo.</li>
      <li><b>Ganancia en pesos.</b> Se calcula con el dólar del día de compra y el del día de venta, así que la subida del dólar también tributa.</li>
      <li><b>Patrimonio.</b> Tus acciones se declaran en la renta, valoradas al 31 de diciembre. Si tienes activos en el exterior por más de 2.000 UVT al 1 de enero, hay además una declaración de activos en el exterior (formulario 160). En <b>Portafolio</b> encuentras el resumen para tu contador.</li>
    </ul>
    <p class="note">Información general según la normativa vigente a diciembre de 2026. Confirma tu caso con un contador; con Trii el tratamiento puede variar porque operas con una firma colombiana.</p>
  </section>

  <section class="card" id="g-practicas"><h2>Buenas prácticas</h2>
    <ol>
      <li><b>Primero las deudas caras y el fondo de emergencia.</b> Pagar una tarjeta al 28 % es una «rentabilidad» garantizada que ninguna acción iguala.</li>
      <li><b>Invierte solo dinero para 5 años o más.</b> Lo que necesites antes (vivienda, estudios) va en ahorro seguro.</li>
      <li><b>Compra siempre en la misma fecha y por el mismo monto.</b> Así compras más acciones cuando están baratas, sin adivinar.</li>
      <li><b>Usa órdenes por monto o límite.</b> Evita la orden «a mercado» fuera del horario de la bolsa de Nueva York.</li>
      <li><b>No uses CFD ni apalancamiento.</b> Compra acciones reales.</li>
      <li><b>No vendas en las caídas.</b> Una caída del 30 % es normal cada pocos años. Revisa tus notas de la Bitácora.</li>
      <li><b>Rebalancea, como mucho, una vez al año.</b> Y solo si una posición se desvía más de 5 puntos de su peso.</li>
      <li><b>Mira el portafolio una vez al mes.</b> Más seguido solo agrega ansiedad.</li>
    </ol>
  </section>

  <section class="card" id="g-glosario"><h2>Glosario</h2><dl class="gloss">
    <dt>13F</dt><dd>Reporte trimestral obligatorio a la SEC donde los grandes fondos de EE. UU. muestran sus acciones.</dd>
    <dt>BRK-B</dt><dd>Acción clase B de Berkshire Hathaway: contiene todo su portafolio y sus negocios propios.</dd>
    <dt>Costo fiscal</dt><dd>Lo que pagaste por una acción, en pesos, incluidas comisiones. Se resta del precio de venta para calcular la ganancia.</dd>
    <dt>Diferencia cambiaria (spread)</dt><dd>Lo que la app cobra por encima de la tasa de referencia al cambiar pesos por dólares.</dd>
    <dt>Fracción de acción</dt><dd>Parte de una acción. Permite invertir montos pequeños en acciones caras.</dd>
    <dt>Ganancia ocasional</dt><dd>Impuesto del 15 % a la ganancia por vender activos que tuviste 2 años o más.</dd>
    <dt>Lote</dt><dd>Cada compra por separado, con su fecha y precio. Al vender se usan los más antiguos primero (FIFO).</dd>
    <dt>Rebalancear</dt><dd>Vender lo que creció de más y comprar lo que quedó atrás para volver a los pesos objetivo.</dd>
    <dt>TIR</dt><dd>Rentabilidad anual que tiene en cuenta cuándo y cuánto aportaste. Es la medida justa para aportes mensuales.</dd>
    <dt>TRM</dt><dd>Tasa Representativa del Mercado: el dólar oficial del día en Colombia.</dd>
    <dt>W-8BEN</dt><dd>Formulario de EE. UU. que certifica que eres inversionista extranjero.</dd>
  </dl></section>

  <section class="card" id="g-faq"><h2>Preguntas frecuentes</h2><div class="faq">
    <details><summary>¿Compuesto compra por mí?</summary><p>No. Te dice qué y cuánto comprar; la compra la haces tú en tu app. No se conecta a ningún bróker ni banco, por seguridad.</p></details>
    <details><summary>¿Dónde quedan mis datos?</summary><p>Solo en el navegador de este equipo. No hay cuentas ni servidores con tu información. Descarga un respaldo en Portafolio → Datos, sobre todo si cambias de celular o borras el navegador.</p></details>
    <details><summary>¿Sigue teniendo sentido seguir a Buffett después de su muerte?</summary><p>Berkshire sigue siendo una empresa de negocios sólidos y diversificados, dirigida por el equipo que él preparó. Comprar BRK-B es apostar por esa empresa, no por una persona. Igual conviene revisarlo cada año.</p></details>
    <details><summary>¿Por qué la proyección es un rango y no un número?</summary><p>Porque nadie sabe cuánto rendirá el mercado. Se simulan 1.000 escenarios con la volatilidad histórica; la franja muestra donde caen 8 de cada 10.</p></details>
    <details><summary>¿Qué pasa si me salto una compra?</summary><p>Nada grave. Retoma en la siguiente fecha. Compuesto te muestra cuántas compras programadas no has registrado.</p></details>
    <details><summary>¿Los datos de precios son en tiempo real?</summary><p>No. Se actualizan cada día hábil al cierre de la bolsa. Para invertir a largo plazo es suficiente.</p></details>
  </div></section>

  <section class="card" id="g-fuentes"><h2>Fuentes de datos y seguridad</h2>
    <p>Datos actualizados automáticamente cada día hábil desde fuentes públicas oficiales:</p>
    <ul>${(d.sources || []).map(s => `<li>${esc(s)}</li>`).join("")}</ul>
    <p>Última actualización: ${esc(new Date(d.updated_at).toLocaleString("es-CO", { dateStyle: "long", timeStyle: "short" }))}.</p>
    <h3>Seguridad</h3>
    <ul>
      <li>Sin cuentas, sin anuncios, sin rastreadores ni servicios de terceros en el navegador.</li>
      <li>Política de seguridad de contenido estricta: la página solo carga código propio.</li>
      <li>Todo lo que escribes se valida y se guarda solo en tu equipo.</li>
      <li>Código abierto y revisable en GitHub.</li>
    </ul>
    <p class="note">Compuesto es una herramienta de educación y referencia, no asesoría financiera personalizada. Rendimientos pasados no garantizan rendimientos futuros. Las proyecciones mezclan ${state.plan.alpha} % el rendimiento de los últimos años y ${100 - state.plan.alpha} % un rendimiento prudente de ${state.plan.anchor} % anual en dólares; puedes cambiarlo en Plan → Ajustes avanzados.</p>
  </section>`);
}
