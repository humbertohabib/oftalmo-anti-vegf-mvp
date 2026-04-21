const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");

const ONE_DAY = 24 * 60 * 60 * 1000;

const db = {
  patients: [],
  notifications: [],
  audit: []
};

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon"
};

function id(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString("hex")}`;
}

function todayISO() {
  return toISODate(new Date());
}

function toISODate(value) {
  const date = value instanceof Date ? value : new Date(`${value}T00:00:00`);
  return date.toISOString().slice(0, 10);
}

function dateOnly(value) {
  return new Date(`${toISODate(value)}T00:00:00`);
}

function addDays(value, days) {
  const date = dateOnly(value);
  date.setDate(date.getDate() + days);
  return toISODate(date);
}

function daysBetween(start, end) {
  return Math.round((dateOnly(end) - dateOnly(start)) / ONE_DAY);
}

function parseBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", chunk => {
      body += chunk.toString("utf8");
      if (body.length > 1_000_000) {
        request.destroy();
        reject(new Error("Payload muito grande."));
      }
    });
    request.on("end", () => {
      if (!body) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch (error) {
        reject(new Error("JSON inválido."));
      }
    });
  });
}

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  response.end(JSON.stringify(payload));
}

function sendError(response, status, message) {
  sendJson(response, status, { error: message });
}

function audit(action, details) {
  db.audit.unshift({
    id: id("audit"),
    action,
    details,
    createdAt: new Date().toISOString()
  });
  db.audit = db.audit.slice(0, 120);
}

function getPatient(patientId) {
  return db.patients.find(patient => patient.id === patientId);
}

function sortApplications(applications) {
  return [...applications].sort((a, b) => b.date.localeCompare(a.date));
}

function getLastApplication(patient) {
  return sortApplications(patient.applications)[0] || null;
}

function nextIntervalForApplication(patient, application) {
  const protocol = patient.protocol;

  if (protocol.type === "FIXO") {
    return protocol.intervalWeeks || 4;
  }

  if (protocol.type === "PRN") {
    return protocol.reviewIntervalWeeks || 4;
  }

  const current = protocol.currentIntervalWeeks || 6;
  const min = protocol.minIntervalWeeks || 4;
  const max = protocol.maxIntervalWeeks || 12;

  if (application?.response === "atividade") {
    return Math.max(min, current - 2);
  }

  if (application?.response === "seca_estavel") {
    return Math.min(max, current + 2);
  }

  return current;
}

function calculateTiming(patient) {
  const last = getLastApplication(patient);
  const baseDate = last?.date || patient.startDate || patient.createdAt.slice(0, 10);
  const intervalWeeks = last
    ? last.plannedIntervalWeeks || patient.protocol.currentIntervalWeeks || nextIntervalForApplication(patient, last)
    : patient.protocol.initialIntervalWeeks || patient.protocol.currentIntervalWeeks || patient.protocol.intervalWeeks || patient.protocol.reviewIntervalWeeks || 4;
  const nextDate = addDays(baseDate, intervalWeeks * 7);
  const delayDays = Math.max(0, daysBetween(nextDate, todayISO()));
  const daysUntil = daysBetween(todayISO(), nextDate);

  let status = "em_dia";
  if (!last) status = "sem_aplicacao";
  if (daysUntil <= 2 && daysUntil >= 0) status = "proximo";
  if (delayDays > 0) status = "atrasado";

  return {
    lastApplicationDate: last?.date || null,
    nextDate,
    intervalWeeks,
    status,
    delayDays,
    daysUntil,
    action: patient.protocol.type === "PRN" ? "Reavaliar necessidade" : "Agendar aplicação"
  };
}

function enrichPatient(patient) {
  return {
    ...patient,
    timing: calculateTiming(patient)
  };
}

function dashboard() {
  const enriched = db.patients.map(enrichPatient);
  const active = enriched.filter(patient => patient.active);
  const late = active.filter(patient => patient.timing.status === "atrasado");
  const upcoming = active.filter(patient => patient.timing.status === "proximo");
  const totalApplications = active.reduce((sum, patient) => sum + patient.applications.length, 0);
  const adherenceRate = active.length ? Math.round(((active.length - late.length) / active.length) * 100) : 100;

  return {
    activePatients: active.length,
    latePatients: late.length,
    upcomingPatients: upcoming.length,
    totalApplications,
    adherenceRate,
    generatedAt: new Date().toISOString()
  };
}

function requiredString(value, field) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Campo obrigatório: ${field}`);
  }
  return value.trim();
}

function normalizeProtocol(input = {}) {
  const type = input.type || "TE";
  if (!["TE", "FIXO", "PRN"].includes(type)) {
    throw new Error("Protocolo inválido.");
  }

  if (type === "FIXO") {
    return {
      type,
      intervalWeeks: Number(input.intervalWeeks || 4),
      label: Number(input.intervalWeeks || 4) >= 8 ? "Intervalo fixo bimestral" : "Intervalo fixo mensal"
    };
  }

  if (type === "PRN") {
    return {
      type,
      reviewIntervalWeeks: Number(input.reviewIntervalWeeks || 4),
      label: "PRN"
    };
  }

  return {
    type,
    currentIntervalWeeks: Number(input.currentIntervalWeeks || 6),
    minIntervalWeeks: Number(input.minIntervalWeeks || 4),
    maxIntervalWeeks: Number(input.maxIntervalWeeks || 12),
    label: "Tratar e Estender"
  };
}

function createPatient(input) {
  const patient = {
    id: id("pac"),
    name: requiredString(input.name, "nome"),
    phone: requiredString(input.phone, "telefone"),
    email: (input.email || "").trim(),
    diagnosis: requiredString(input.diagnosis, "diagnóstico"),
    treatedEye: requiredString(input.treatedEye, "olho tratado"),
    medication: (input.medication || "Aflibercepte").trim(),
    protocol: normalizeProtocol(input.protocol),
    active: input.active !== false,
    consentWhatsApp: Boolean(input.consentWhatsApp),
    consentPush: Boolean(input.consentPush),
    notes: (input.notes || "").trim(),
    startDate: input.startDate || todayISO(),
    createdAt: new Date().toISOString(),
    applications: []
  };

  db.patients.unshift(patient);
  audit("patient.created", { patientId: patient.id, name: patient.name });
  return enrichPatient(patient);
}

function updatePatient(patient, input) {
  const editable = ["name", "phone", "email", "diagnosis", "treatedEye", "medication", "notes", "startDate"];
  editable.forEach(field => {
    if (input[field] !== undefined) patient[field] = String(input[field]).trim();
  });

  if (input.protocol) patient.protocol = normalizeProtocol(input.protocol);
  if (input.active !== undefined) patient.active = Boolean(input.active);
  if (input.consentWhatsApp !== undefined) patient.consentWhatsApp = Boolean(input.consentWhatsApp);
  if (input.consentPush !== undefined) patient.consentPush = Boolean(input.consentPush);

  audit("patient.updated", { patientId: patient.id });
  return enrichPatient(patient);
}

function addApplication(patient, input) {
  const application = {
    id: id("app"),
    date: input.date || todayISO(),
    medication: (input.medication || patient.medication || "Anti-VEGF").trim(),
    eye: input.eye || patient.treatedEye,
    response: input.response || "manter",
    notes: (input.notes || "").trim(),
    createdAt: new Date().toISOString()
  };

  if (!["seca_estavel", "atividade", "manter"].includes(application.response)) {
    throw new Error("Resposta clínica inválida.");
  }

  application.plannedIntervalWeeks = nextIntervalForApplication(patient, application);

  if (patient.protocol.type === "TE") {
    patient.protocol.currentIntervalWeeks = application.plannedIntervalWeeks;
  }

  patient.applications.unshift(application);
  audit("application.created", { patientId: patient.id, applicationId: application.id });
  return enrichPatient(patient);
}

function createNotification(patient, channel, audience, reason) {
  const timing = calculateTiming(patient);
  const message =
    audience === "paciente"
      ? `Olá, ${patient.name}. Sua próxima ${timing.action.toLowerCase()} está prevista para ${formatBR(timing.nextDate)}.`
      : `${patient.name} (${patient.diagnosis}) está com status ${statusLabel(timing.status)}. Próxima data: ${formatBR(timing.nextDate)}.`;

  const notification = {
    id: id("not"),
    patientId: patient.id,
    patientName: patient.name,
    channel,
    audience,
    reason,
    message,
    status: "simulado",
    createdAt: new Date().toISOString()
  };

  db.notifications.unshift(notification);
  db.notifications = db.notifications.slice(0, 100);
  audit("notification.simulated", { patientId: patient.id, channel, audience, reason });
  return notification;
}

function runNotificationSweep(daysAhead = 3) {
  const created = [];
  db.patients.map(enrichPatient).filter(patient => patient.active).forEach(patient => {
    const timing = patient.timing;
    const shouldNotify = timing.status === "atrasado" || (timing.daysUntil >= 0 && timing.daysUntil <= daysAhead);
    if (!shouldNotify) return;

    created.push(createNotification(patient, "interno", "clinica", timing.status));
    if (patient.consentWhatsApp) {
      created.push(createNotification(patient, "whatsapp", "paciente", timing.status));
    } else if (patient.consentPush) {
      created.push(createNotification(patient, "push", "paciente", timing.status));
    }
  });
  return created;
}

function statusLabel(status) {
  const labels = {
    atrasado: "atrasado",
    proximo: "próximo",
    em_dia: "em dia",
    sem_aplicacao: "sem aplicação registrada"
  };
  return labels[status] || status;
}

function formatBR(isoDate) {
  const [year, month, day] = isoDate.split("-");
  return `${day}/${month}/${year}`;
}

function seed() {
  if (db.patients.length) return;

  const samples = [
    {
      name: "Maria Aparecida Silva",
      phone: "+55 11 99999-0101",
      email: "maria@example.com",
      diagnosis: "DMRI neovascular",
      treatedEye: "OD",
      medication: "Aflibercepte",
      protocol: { type: "TE", currentIntervalWeeks: 6 },
      consentWhatsApp: true,
      startDate: addDays(todayISO(), -84),
      applications: [
        { date: addDays(todayISO(), -49), medication: "Aflibercepte", eye: "OD", response: "seca_estavel", notes: "OCT seco." },
        { date: addDays(todayISO(), -91), medication: "Aflibercepte", eye: "OD", response: "manter", notes: "Indução." }
      ]
    },
    {
      name: "João Carlos Mendes",
      phone: "+55 21 98888-0202",
      diagnosis: "Edema macular diabético",
      treatedEye: "OE",
      medication: "Ranibizumabe",
      protocol: { type: "FIXO", intervalWeeks: 4 },
      consentWhatsApp: true,
      startDate: addDays(todayISO(), -70),
      applications: [
        { date: addDays(todayISO(), -36), medication: "Ranibizumabe", eye: "OE", response: "manter", notes: "Manter mensal." }
      ]
    },
    {
      name: "Helena Rocha",
      phone: "+55 31 97777-0303",
      diagnosis: "Oclusão de veia central da retina",
      treatedEye: "OD",
      medication: "Bevacizumabe",
      protocol: { type: "PRN", reviewIntervalWeeks: 4 },
      consentPush: true,
      startDate: addDays(todayISO(), -28),
      applications: [
        { date: addDays(todayISO(), -24), medication: "Bevacizumabe", eye: "OD", response: "atividade", notes: "Reavaliar em 4 semanas." }
      ]
    },
    {
      name: "Renata Albuquerque",
      phone: "+55 41 96666-0404",
      email: "renata.albuquerque@example.com",
      diagnosis: "DMRI neovascular",
      treatedEye: "OE",
      medication: "Faricimabe",
      protocol: { type: "TE", currentIntervalWeeks: 10 },
      consentWhatsApp: true,
      consentPush: true,
      startDate: addDays(todayISO(), -140),
      notes: "Prefere agendamento no período da manhã.",
      applications: [
        { date: addDays(todayISO(), -30), medication: "Faricimabe", eye: "OE", response: "seca_estavel", notes: "Sem fluido intrarretiniano." },
        { date: addDays(todayISO(), -100), medication: "Faricimabe", eye: "OE", response: "seca_estavel", notes: "Estender intervalo." }
      ]
    },
    {
      name: "Carlos Eduardo Nogueira",
      phone: "+55 51 95555-0505",
      diagnosis: "Edema macular diabético",
      treatedEye: "AO",
      medication: "Aflibercepte",
      protocol: { type: "FIXO", intervalWeeks: 8 },
      consentWhatsApp: true,
      startDate: addDays(todayISO(), -180),
      notes: "Acompanhado pela filha para transporte.",
      applications: [
        { date: addDays(todayISO(), -62), medication: "Aflibercepte", eye: "AO", response: "manter", notes: "Controle bimestral." },
        { date: addDays(todayISO(), -118), medication: "Aflibercepte", eye: "AO", response: "manter", notes: "Boa adesão." }
      ]
    },
    {
      name: "Sônia Regina Matos",
      phone: "+55 71 94444-0606",
      diagnosis: "Oclusão venosa da retina",
      treatedEye: "OD",
      medication: "Ranibizumabe",
      protocol: { type: "PRN", reviewIntervalWeeks: 4 },
      consentPush: true,
      startDate: addDays(todayISO(), -92),
      notes: "Paciente em reavaliação conforme OCT.",
      applications: [
        { date: addDays(todayISO(), -35), medication: "Ranibizumabe", eye: "OD", response: "atividade", notes: "Persistência de edema." }
      ]
    },
    {
      name: "Paulo Henrique Duarte",
      phone: "+55 85 93333-0707",
      email: "paulo.duarte@example.com",
      diagnosis: "Membrana neovascular miópica",
      treatedEye: "OE",
      medication: "Bevacizumabe",
      protocol: { type: "FIXO", intervalWeeks: 4 },
      consentWhatsApp: true,
      startDate: addDays(todayISO(), -58),
      applications: [
        { date: addDays(todayISO(), -26), medication: "Bevacizumabe", eye: "OE", response: "manter", notes: "Retorno em 4 semanas." }
      ]
    },
    {
      name: "Lúcia Fernandes Costa",
      phone: "+55 61 92222-0808",
      diagnosis: "DMRI neovascular",
      treatedEye: "OD",
      medication: "Aflibercepte",
      protocol: { type: "TE", currentIntervalWeeks: 4 },
      consentWhatsApp: true,
      startDate: addDays(todayISO(), -56),
      notes: "Reduzido intervalo após atividade em OCT.",
      applications: [
        { date: addDays(todayISO(), -20), medication: "Aflibercepte", eye: "OD", response: "atividade", notes: "Reativação discreta." }
      ]
    },
    {
      name: "Marcos Vinícius Lima",
      phone: "+55 19 91111-0909",
      diagnosis: "Edema macular diabético",
      treatedEye: "OE",
      medication: "Faricimabe",
      protocol: { type: "TE", currentIntervalWeeks: 8 },
      consentWhatsApp: false,
      consentPush: true,
      startDate: addDays(todayISO(), -110),
      applications: [
        { date: addDays(todayISO(), -14), medication: "Faricimabe", eye: "OE", response: "seca_estavel", notes: "Boa resposta anatômica." },
        { date: addDays(todayISO(), -70), medication: "Faricimabe", eye: "OE", response: "manter", notes: "Sem intercorrências." }
      ]
    },
    {
      name: "Adriana Pires Gomes",
      phone: "+55 27 90000-1010",
      email: "adriana.pires@example.com",
      diagnosis: "Outra indicação retiniana",
      treatedEye: "OD",
      medication: "Ranibizumabe",
      protocol: { type: "PRN", reviewIntervalWeeks: 6 },
      consentWhatsApp: true,
      startDate: addDays(todayISO(), -7),
      notes: "Caso novo aguardando primeira aplicação registrada.",
      applications: []
    },
    {
      name: "Roberto Seixas Andrade",
      phone: "+55 62 98800-1111",
      diagnosis: "Oclusão venosa da retina",
      treatedEye: "OE",
      medication: "Aflibercepte",
      protocol: { type: "FIXO", intervalWeeks: 4 },
      consentWhatsApp: true,
      startDate: addDays(todayISO(), -90),
      notes: "Faltou ao último agendamento; prioridade para contato.",
      applications: [
        { date: addDays(todayISO(), -45), medication: "Aflibercepte", eye: "OE", response: "manter", notes: "Manter mensal; risco de perda de seguimento." }
      ]
    },
    {
      name: "Beatriz Moura Tavares",
      phone: "+55 48 97700-1212",
      diagnosis: "DMRI neovascular",
      treatedEye: "AO",
      medication: "Faricimabe",
      protocol: { type: "TE", currentIntervalWeeks: 12 },
      consentPush: true,
      startDate: addDays(todayISO(), -210),
      notes: "Tratamento bilateral em fase estável.",
      applications: [
        { date: addDays(todayISO(), -72), medication: "Faricimabe", eye: "AO", response: "seca_estavel", notes: "Máximo intervalo planejado." },
        { date: addDays(todayISO(), -156), medication: "Faricimabe", eye: "AO", response: "seca_estavel", notes: "Estável." }
      ]
    },
    {
      name: "Nelson Ferreira Reis",
      phone: "+55 98 96600-1313",
      diagnosis: "Edema macular diabético",
      treatedEye: "OD",
      medication: "Bevacizumabe",
      protocol: { type: "FIXO", intervalWeeks: 4 },
      consentWhatsApp: true,
      startDate: addDays(todayISO(), -40),
      notes: "Paciente com aplicação prevista para hoje.",
      applications: [
        { date: addDays(todayISO(), -28), medication: "Bevacizumabe", eye: "OD", response: "manter", notes: "Repetir em 4 semanas." }
      ]
    },
    {
      name: "Tatiana Ribeiro Castro",
      phone: "+55 13 95500-1414",
      email: "tatiana.castro@example.com",
      diagnosis: "Membrana neovascular miópica",
      treatedEye: "OE",
      medication: "Ranibizumabe",
      protocol: { type: "PRN", reviewIntervalWeeks: 4 },
      consentWhatsApp: true,
      consentPush: true,
      startDate: addDays(todayISO(), -18),
      notes: "Reavaliação próxima; secretária deve confirmar presença.",
      applications: [
        { date: addDays(todayISO(), -25), medication: "Ranibizumabe", eye: "OE", response: "manter", notes: "Avaliar necessidade." }
      ]
    }
  ];

  samples.forEach(sample => {
    const patient = createPatient(sample);
    const saved = getPatient(patient.id);
    saved.applications = sample.applications.map(application => ({
      id: id("app"),
      createdAt: new Date().toISOString(),
      plannedIntervalWeeks: saved.protocol.currentIntervalWeeks || saved.protocol.intervalWeeks || saved.protocol.reviewIntervalWeeks || 4,
      ...application
    }));
  });
  audit("system.seeded", { patients: db.patients.length });
}

function routeApi(request, response, url) {
  const method = request.method;
  const parts = url.pathname.split("/").filter(Boolean);

  if (method === "GET" && url.pathname === "/api/state") {
    sendJson(response, 200, {
      dashboard: dashboard(),
      patients: db.patients.map(enrichPatient),
      notifications: db.notifications,
      audit: db.audit
    });
    return;
  }

  if (method === "POST" && url.pathname === "/api/patients") {
    parseBody(request)
      .then(input => sendJson(response, 201, createPatient(input)))
      .catch(error => sendError(response, 400, error.message));
    return;
  }

  if ((method === "PUT" || method === "PATCH") && parts[0] === "api" && parts[1] === "patients" && parts.length === 3) {
    const patient = getPatient(parts[2]);
    if (!patient) return sendError(response, 404, "Paciente não encontrado.");
    parseBody(request)
      .then(input => sendJson(response, 200, updatePatient(patient, input)))
      .catch(error => sendError(response, 400, error.message));
    return;
  }

  if (method === "POST" && parts[0] === "api" && parts[1] === "patients" && parts[3] === "applications") {
    const patient = getPatient(parts[2]);
    if (!patient) return sendError(response, 404, "Paciente não encontrado.");
    parseBody(request)
      .then(input => sendJson(response, 201, addApplication(patient, input)))
      .catch(error => sendError(response, 400, error.message));
    return;
  }

  if (method === "POST" && url.pathname === "/api/notifications/run") {
    parseBody(request)
      .then(input => sendJson(response, 201, { created: runNotificationSweep(Number(input.daysAhead || 3)) }))
      .catch(error => sendError(response, 400, error.message));
    return;
  }

  if (method === "POST" && parts[0] === "api" && parts[1] === "patients" && parts[3] === "notifications") {
    const patient = getPatient(parts[2]);
    if (!patient) return sendError(response, 404, "Paciente não encontrado.");
    parseBody(request)
      .then(input => sendJson(response, 201, createNotification(patient, input.channel || "whatsapp", input.audience || "paciente", "manual")))
      .catch(error => sendError(response, 400, error.message));
    return;
  }

  sendError(response, 404, "Rota não encontrada.");
}

function serveStatic(request, response, url) {
  let filePath = url.pathname === "/" ? "/index.html" : url.pathname;
  filePath = path.normalize(filePath).replace(/^(\.\.[/\\])+/, "");
  const absolutePath = path.join(PUBLIC_DIR, filePath);

  if (!absolutePath.startsWith(PUBLIC_DIR)) {
    response.writeHead(403);
    response.end("Acesso negado.");
    return;
  }

  fs.readFile(absolutePath, (error, content) => {
    if (error) {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Arquivo não encontrado.");
      return;
    }

    const ext = path.extname(absolutePath);
    response.writeHead(200, {
      "Content-Type": contentTypes[ext] || "application/octet-stream",
      "Cache-Control": ext === ".html" ? "no-store" : "public, max-age=3600"
    });
    response.end(content);
  });
}

function createServer() {
  seed();
  return http.createServer((request, response) => {
    const url = new URL(request.url, `http://${request.headers.host}`);

    if (url.pathname.startsWith("/api/")) {
      routeApi(request, response, url);
      return;
    }

    serveStatic(request, response, url);
  });
}

if (require.main === module) {
  createServer().listen(PORT, () => {
    console.log(`Oftalmo anti-VEGF MVP rodando em http://localhost:${PORT}`);
  });
}

module.exports = {
  createServer,
  calculateTiming,
  nextIntervalForApplication,
  normalizeProtocol
};
