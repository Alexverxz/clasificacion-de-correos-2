// ============================================================================
// DETECTOR DE SPAM EN GMAIL (OAuth 2.0 + Gmail API + Motor Heurístico en Español)
// ============================================================================

const CLIENT_ID = "142301182825-fn31eu71sp4na0nrkm7mbromvsm9c42u.apps.googleusercontent.com";
const SCOPES = "https://www.googleapis.com/auth/gmail.modify";

let tokenClient = null;
let accessToken = null;
let correosAnalizados = [];

document.addEventListener("DOMContentLoaded", () => {
  configurarEventosUI();
  inicializarGoogleOAuth();
});

function validarClientIdConfigurado() {
  if (!CLIENT_ID || CLIENT_ID.startsWith("TU_CLIENT_ID") || CLIENT_ID.startsWith("123456789012-ejemplo")) {
    alert("Falta poner tu Client ID real (.apps.googleusercontent.com) en CLIENT_ID dentro de script.js.");
    return false;
  }
  if (CLIENT_ID.startsWith("GOCSPX-")) {
    alert(
      "Ese código que empieza con GOCSPX- es el Client Secret, no el Client ID. Copia el ID de cliente que termina en .apps.googleusercontent.com desde Credenciales en Google Cloud."
    );
    return false;
  }
  return true;
}

function inicializarGoogleOAuth() {
  if (!validarClientIdConfigurado()) return;

  const esperarGoogle = setInterval(() => {
    if (window.google?.accounts?.oauth2) {
      clearInterval(esperarGoogle);
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPES,
        callback: async (respuesta) => {
          if (respuesta.error) {
            actualizarTextoEstado(`Error de autenticación: ${respuesta.error}`);
            return;
          }
          accessToken = respuesta.access_token;
          actualizarUIConectado(true);
          await leerYAnalizarCorreos();
        }
      });
    }
  }, 200);
}

function configurarEventosUI() {
  document.getElementById("btn-conectar").addEventListener("click", () => {
    if (!validarClientIdConfigurado()) return;
    if (!tokenClient) {
      alert("Aún está cargando el servicio de Google. Espera un segundo e intenta de nuevo.");
      return;
    }
    tokenClient.requestAccessToken({ prompt: "consent" });
  });

  document.getElementById("btn-cerrar-sesion").addEventListener("click", () => {
    if (accessToken && window.google?.accounts?.oauth2) {
      google.accounts.oauth2.revoke(accessToken, () => {});
    }
    accessToken = null;
    correosAnalizados = [];
    actualizarUIConectado(false);
    limpiarResultadosUI();
  });

  document.getElementById("btn-analizar").addEventListener("click", async () => {
    await leerYAnalizarCorreos();
  });

  document.getElementById("btn-mover-todos-spam").addEventListener("click", async () => {
    const checkboxes = Array.from(document.querySelectorAll(".check-spam:checked"));
    if (checkboxes.length === 0) {
      alert("No hay correos seleccionados para mandar a SPAM.");
      return;
    }

    const confirmar = confirm(
      `¿Seguro que deseas mover ${checkboxes.length} correo(s) a la carpeta SPAM de tu Gmail?`
    );
    if (!confirmar) return;

    const btn = document.getElementById("btn-mover-todos-spam");
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span> Moviendo...`;

    for (const cb of checkboxes) {
      await moverCorreoASpam(cb.value, false);
    }

    btn.disabled = false;
    btn.innerHTML = `<i class="bi bi-trash3 me-1"></i> Mandar seleccionados a SPAM`;
    renderizarResultados();
  });
}

function actualizarUIConectado(conectado) {
  const badge = document.getElementById("estado-sesion");
  const btnConectar = document.getElementById("btn-conectar");
  const btnSalir = document.getElementById("btn-cerrar-sesion");
  const btnAnalizar = document.getElementById("btn-analizar");

  if (conectado) {
    badge.className = "badge bg-success-subtle text-success border border-success px-3 py-2";
    badge.textContent = "Conectado a Gmail";
    btnConectar.classList.add("d-none");
    btnSalir.classList.remove("d-none");
    btnAnalizar.disabled = false;
  } else {
    badge.className = "badge bg-secondary-subtle text-secondary border border-secondary px-3 py-2";
    badge.textContent = "Desconectado";
    btnConectar.classList.remove("d-none");
    btnSalir.classList.add("d-none");
    btnAnalizar.disabled = true;
    actualizarTextoEstado("Sesión cerrada. Conecta tu cuenta para analizar tus correos.");
  }
}

function actualizarTextoEstado(texto) {
  document.getElementById("texto-estado").textContent = texto;
}

function limpiarResultadosUI() {
  document.getElementById("panel-resumen").classList.add("d-none");
  document.getElementById("seccion-spam").classList.add("d-none");
  document.getElementById("seccion-seguros").classList.add("d-none");
  document.getElementById("lista-spam").innerHTML = "";
  document.getElementById("lista-seguros").innerHTML = "";
}

async function leerYAnalizarCorreos() {
  if (!accessToken) return;

  const cantidad = Number(document.getElementById("select-cantidad").value || 20);
  const btnAnalizar = document.getElementById("btn-analizar");
  btnAnalizar.disabled = true;
  actualizarTextoEstado(`Leyendo los últimos ${cantidad} correos de tu bandeja de entrada...`);

  try {
    const resLista = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=in:inbox&maxResults=${cantidad}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const dataLista = await resLista.json();
    const mensajesRef = dataLista.messages || [];

    if (mensajesRef.length === 0) {
      actualizarTextoEstado("No se encontraron correos en tu bandeja de entrada.");
      btnAnalizar.disabled = false;
      return;
    }

    const promesas = mensajesRef.map((m) =>
      fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=full`, {
        headers: { Authorization: `Bearer ${accessToken}` }
      }).then((r) => r.json())
    );

    const mensajesCompletos = await Promise.all(promesas);

    correosAnalizados = mensajesCompletos.map((msg) => {
      const datos = extraerDatosCorreo(msg);
      const analisis = evaluarSpam(datos);
      return {
        ...datos,
        ...analisis,
        movidoASpam: false
      };
    });

    renderizarResultados();
    actualizarTextoEstado(
      `Análisis completado: se revisaron ${correosAnalizados.length} correos de tu bandeja de entrada.`
    );
  } catch (error) {
    console.error("Error leyendo Gmail:", error);
    actualizarTextoEstado("Ocurrió un error al consultar Gmail. Revisa la consola o vuelve a conectar.");
  } finally {
    btnAnalizar.disabled = false;
  }
}

function extraerDatosCorreo(msg) {
  const headers = msg.payload?.headers || [];
  const getHeader = (nombre) =>
    headers.find((h) => h.name.toLowerCase() === nombre.toLowerCase())?.value || "";

  const remitente = getHeader("From") || "Remitente desconocido";
  const asunto = getHeader("Subject") || "(Sin asunto)";
  const fecha = getHeader("Date") || "";
  const replyTo = getHeader("Reply-To") || "";
  const listUnsubscribe = getHeader("List-Unsubscribe") || "";
  const cuerpoTexto = extraerCuerpoPlano(msg.payload) || msg.snippet || "";

  return {
    id: msg.id,
    remitente,
    asunto,
    fecha,
    replyTo,
    listUnsubscribe,
    snippet: msg.snippet || "",
    cuerpo: cuerpoTexto
  };
}

function extraerCuerpoPlano(payload) {
  if (!payload) return "";

  if (payload.body?.data) {
    return decodificarBase64Url(payload.body.data);
  }

  if (Array.isArray(payload.parts)) {
    const parteTexto = payload.parts.find((p) => p.mimeType === "text/plain");
    if (parteTexto?.body?.data) {
      return decodificarBase64Url(parteTexto.body.data);
    }
    for (const parte of payload.parts) {
      const anidado = extraerCuerpoPlano(parte);
      if (anidado) return anidado;
    }
  }
  return "";
}

function decodificarBase64Url(base64Url) {
  try {
    const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(base64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder("utf-8").decode(bytes);
  } catch (_) {
    return "";
  }
}

function evaluarSpam(correo) {
  let puntaje = 0;
  const motivos = [];

  const asunto = correo.asunto;
  const textoCompleto = `${correo.asunto} ${correo.cuerpo}`.toLowerCase();
  const remitenteLower = correo.remitente.toLowerCase();

  const patronesSpam = [
    {
      regex: /\b(ganaste|premio|loter[ií]a|sorteo|reclama tu|felicidades)\b/i,
      pts: 30,
      motivo: "Promesa de premio o sorteo"
    },
    {
      regex: /\b(urgente|último aviso|cuenta suspendida|bloqueada|verifica tu cuenta|acción requerida)\b/i,
      pts: 28,
      motivo: "Lenguaje de urgencia o amenaza de bloqueo"
    },
    {
      regex: /\b(dinero rápido|ingresos extra|crédito preaprobado|préstamo inmediato|inversión garantizada|cripto|bitcoin)\b/i,
      pts: 25,
      motivo: "Oferta financiera sospechosa"
    },
    {
      regex: /\b(gratis|100% gratis|sin costo|oferta exclusiva|descuento del [789]\d%)\b/i,
      pts: 15,
      motivo: "Gancho promocional agresivo"
    },
    {
      regex: /\b(contraseña|nip|datos bancarios|tarjeta de crédito|cvv|actualiza tus datos)\b/i,
      pts: 30,
      motivo: "Solicitud de datos sensibles o bancarios"
    },
    {
      regex: /\b(viagra|casino|apuestas|jackpot|adultos)\b/i,
      pts: 35,
      motivo: "Contenido típico de correo basura"
    }
  ];

  for (const regla of patronesSpam) {
    if (regla.regex.test(textoCompleto)) {
      puntaje += regla.pts;
      motivos.push(regla.motivo);
    }
  }

  const letras = asunto.replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑ]/g, "");
  const mayusculas = asunto.replace(/[^A-ZÁÉÍÓÚÑ]/g, "");
  if (letras.length >= 8 && mayusculas.length / letras.length > 0.65) {
    puntaje += 18;
    motivos.push("Asunto escrito mayormente en MAYÚSCULAS");
  }

  if ((asunto.match(/[!¡?¿$]/g) || []).length >= 3) {
    puntaje += 15;
    motivos.push("Uso excesivo de signos de exclamación o símbolos");
  }

  const urls = correo.cuerpo.match(/https?:\/\/[^\s"'<>]+/gi) || [];
  const acortadores = /(bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|is\.gd|cutt\.ly|rb\.gy)/i;
  if (urls.some((u) => acortadores.test(u))) {
    puntaje += 25;
    motivos.push("Contiene enlaces acortados que ocultan el destino real");
  }

  if (urls.length >= 6) {
    puntaje += 15;
    motivos.push(`Contiene demasiados enlaces (${urls.length} URLs)`);
  }

  const dominioFrom = extraerDominio(remitenteLower);
  const dominioReply = extraerDominio(correo.replyTo.toLowerCase());
  if (dominioFrom && dominioReply && dominioFrom !== dominioReply) {
    puntaje += 20;
    motivos.push(`El dominio de respuesta (${dominioReply}) no coincide con el remitente (${dominioFrom})`);
  }

  const esDominioGratuito = /(gmail\.com|hotmail\.com|outlook\.com|yahoo\.com)$/.test(dominioFrom);
  const mencionaEntidad =
    /(banco|bbva|banamex|santander|sat|netflix|amazon|paypal|apple|microsoft|soporte técnico)/i.test(
      correo.remitente
    );
  if (esDominioGratuito && mencionaEntidad) {
    puntaje += 35;
    motivos.push("Posible suplantación: usa correo gratuito haciéndose pasar por una empresa/institución");
  }

  if (correo.listUnsubscribe && puntaje < 30) {
    puntaje = Math.max(0, puntaje - 10);
  }

  const scoreFinal = Math.min(100, puntaje);
  const esSpam = scoreFinal >= 45;

  return {
    score: scoreFinal,
    esSpam,
    motivos: motivos.length > 0 ? motivos : ["Sin indicadores de riesgo detectados"]
  };
}

function extraerDominio(textoCorreo) {
  const match = textoCorreo.match(/@([a-z0-9.-]+\.[a-z]{2,})/i);
  return match ? match[1] : "";
}

async function moverCorreoASpam(messageId, reRender = true) {
  if (!accessToken) return;

  try {
    const res = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageId}/modify`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          addLabelIds: ["SPAM"],
          removeLabelIds: ["INBOX"]
        })
      }
    );

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const correo = correosAnalizados.find((c) => c.id === messageId);
    if (correo) {
      correo.movidoASpam = true;
    }

    if (reRender) {
      renderizarResultados();
    }
  } catch (error) {
    console.error("Error al mover correo a SPAM:", error);
    alert("No se pudo mover el correo a SPAM. Verifica los permisos de tu cuenta.");
  }
}

function renderizarResultados() {
  const pendientes = correosAnalizados.filter((c) => !c.movidoASpam);
  const spamList = pendientes.filter((c) => c.esSpam);
  const segurosList = pendientes.filter((c) => !c.esSpam);

  document.getElementById("panel-resumen").classList.remove("d-none");
  document.getElementById("contador-total").textContent = pendientes.length;
  document.getElementById("contador-spam").textContent = spamList.length;
  document.getElementById("contador-seguros").textContent = segurosList.length;

  const secSpam = document.getElementById("seccion-spam");
  const contSpam = document.getElementById("lista-spam");
  const secSeguros = document.getElementById("seccion-seguros");
  const contSeguros = document.getElementById("lista-seguros");

  contSpam.innerHTML = "";
  contSeguros.innerHTML = "";

  if (spamList.length > 0) {
    secSpam.classList.remove("d-none");
    spamList.forEach((correo) => {
      contSpam.appendChild(crearTarjetaCorreo(correo, true));
    });
  } else {
    secSpam.classList.add("d-none");
  }

  if (segurosList.length > 0) {
    secSeguros.classList.remove("d-none");
    segurosList.forEach((correo) => {
      contSeguros.appendChild(crearTarjetaCorreo(correo, false));
    });
  } else {
    secSeguros.classList.add("d-none");
  }
}

function crearTarjetaCorreo(correo, esSpam) {
  const col = document.createElement("div");
  col.className = "col-12";

  const badgesMotivos = correo.motivos
    .map(
      (m) =>
        `<span class="badge ${
          esSpam
            ? "bg-danger-subtle text-danger border border-danger-subtle"
            : "bg-secondary-subtle text-secondary border border-secondary"
        } me-1 mb-1">${escaparHTML(m)}</span>`
    )
    .join("");

  col.innerHTML = `
    <div class="card tarjeta-correo ${esSpam ? "tarjeta-spam" : "tarjeta-segura"} p-3">
      <div class="d-flex flex-column flex-md-row justify-content-between align-items-md-start gap-2 mb-2">
        <div class="d-flex align-items-start gap-2">
          ${
            esSpam
              ? `<input class="form-check-input mt-1 check-spam" type="checkbox" value="${escaparHTML(
                  correo.id
                )}" checked title="Seleccionar para mandar a SPAM">`
              : ""
          }
          <div>
            <div class="fw-bold">${escaparHTML(correo.asunto)}</div>
            <div class="small text-secondary">${escaparHTML(correo.remitente)}</div>
          </div>
        </div>

        <div class="d-flex align-items-center gap-2 flex-shrink-0">
          <span class="badge ${
            esSpam ? "bg-danger" : "bg-success"
          } px-2 py-1">Riesgo Spam: ${correo.score}%</span>
          ${
            esSpam
              ? `<button type="button" class="btn btn-outline-danger btn-sm btn-enviar-spam">
                  <i class="bi bi-shield-x me-1"></i> Mandar a SPAM
                 </button>
                 <button type="button" class="btn btn-outline-secondary btn-sm btn-marcar-seguro">
                  No es spam
                 </button>`
              : `<button type="button" class="btn btn-outline-warning btn-sm btn-enviar-spam">
                  <i class="bi bi-exclamation-circle me-1"></i> Marcar como SPAM
                 </button>`
          }
        </div>
      </div>

      <p class="snippet-correo small mb-2">${escaparHTML(correo.snippet || correo.cuerpo)}</p>

      <div>${badgesMotivos}</div>
    </div>
  `;

  col.querySelector(".btn-enviar-spam")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = "Moviendo...";
    await moverCorreoASpam(correo.id, true);
  });

  col.querySelector(".btn-marcar-seguro")?.addEventListener("click", () => {
    correo.esSpam = false;
    correo.score = 0;
    correo.motivos = ["Marcado manualmente como correo legítimo"];
    renderizarResultados();
  });

  return col;
}

function escaparHTML(texto) {
  return String(texto ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}