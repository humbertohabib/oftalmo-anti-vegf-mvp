const state = {
  patients: [],
  dashboard: {},
  notifications: [],
  activeView: "patients",
  deferredInstallPrompt: null
};

const els = {
  metricActive: document.querySelector("#metricActive"),
  metricLate: document.querySelector("#metricLate"),
  metricUpcoming: document.querySelector("#metricUpcoming"),
  metricAdherence: document.querySelector("#metricAdherence"),
  patientForm: document.querySelector("#patientForm"),
  patientsList: document.querySelector("#patientsList"),
  scheduleList: document.querySelector("#scheduleList"),
  lateList: document.querySelector("#lateList"),
  notificationsList: document.querySelector("#notificationsList"),
  searchInput: document.querySelector("#searchInput"),
  statusFilter: document.querySelector("#statusFilter"),
  runNotificationsButton: document.querySelector("#runNotificationsButton"),
  applicationDialog: document.querySelector("#applicationDialog"),
  applicationForm: document.querySelector("#applicationForm"),
  dialogPatientName: document.querySelector("#dialogPatientName"),
  toast: document.querySelector("#toast"),
  installButton: document.querySelector("#installButton")
};

const statusLabels = {
  atrasado: "Atrasado",
  proximo: "Próximo",
  em_dia: "Em dia",
  sem_aplicacao: "Sem aplicação"
};

const protocolLabels = {
  TE: "Tratar e Estender",
  FIXO: "Intervalo fixo",
  PRN: "PRN"
};

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function formatDate(isoDate) {
  if (!isoDate) return "Sem registro";
  const [year, month, day] = isoDate.split("-");
  return `${day}/${month}/${year}`;
}

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || "Falha na requisição.");
  }
  return payload;
}

async function loadState() {
  const payload = await api("/api/state");
  state.dashboard = payload.dashboard;
  state.patients = payload.patients;
  state.notifications = payload.notifications;
  render();
}

function render() {
  renderMetrics();
  renderPatients();
  renderSchedule();
  renderLate();
  renderNotifications();
}

function renderMetrics() {
  els.metricActive.textContent = state.dashboard.activePatients ?? 0;
  els.metricLate.textContent = state.dashboard.latePatients ?? 0;
  els.metricUpcoming.textContent = state.dashboard.upcomingPatients ?? 0;
  els.metricAdherence.textContent = `${state.dashboard.adherenceRate ?? 0}%`;
}

function filteredPatients() {
  const query = els.searchInput.value.trim().toLowerCase();
  const status = els.statusFilter.value;

  return state.patients.filter(patient => {
    const text = `${patient.name} ${patient.phone} ${patient.diagnosis}`.toLowerCase();
    const matchesQuery = !query || text.includes(query);
    const matchesStatus = status === "todos" || patient.timing.status === status;
    return matchesQuery && matchesStatus;
  });
}

function renderPatients() {
  const patients = filteredPatients();

  if (!patients.length) {
    els.patientsList.innerHTML = `<div class="panel compact empty-state">Nenhum paciente encontrado para os filtros atuais.</div>`;
    return;
  }

  els.patientsList.innerHTML = patients.map(patientCard).join("");
}

function patientCard(patient) {
  const timing = patient.timing;
  const history = patient.applications.slice(0, 4).map(app => `${formatDate(app.date)} ${escapeHtml(app.eye)}`).join(" · ");
  const delayText = timing.delayDays > 0 ? `${timing.delayDays} dia(s)` : "Sem atraso";

  return `
    <article class="patient-card">
      <div class="patient-main">
        <div class="patient-heading">
          <h3>${escapeHtml(patient.name)}</h3>
          <span class="badge ${timing.status}">${statusLabels[timing.status]}</span>
        </div>

        <div class="patient-meta">
          <div><span>Diagnóstico</span><strong>${escapeHtml(patient.diagnosis)}</strong></div>
          <div><span>Olho</span><strong>${escapeHtml(patient.treatedEye)}</strong></div>
          <div><span>Protocolo</span><strong>${protocolLabels[patient.protocol.type]}</strong></div>
          <div><span>Próxima ação</span><strong>${formatDate(timing.nextDate)}</strong></div>
        </div>

        <div class="patient-meta">
          <div><span>Telefone</span><strong>${escapeHtml(patient.phone)}</strong></div>
          <div><span>Medicamento</span><strong>${escapeHtml(patient.medication)}</strong></div>
          <div><span>Intervalo</span><strong>${timing.intervalWeeks} semanas</strong></div>
          <div><span>Atraso</span><strong>${delayText}</strong></div>
        </div>

        <div class="history">
          <strong>Histórico:</strong>
          <span>${history || "Ainda sem aplicação registrada"}</span>
        </div>
      </div>

      <div class="patient-actions">
        <button class="primary-button" data-action="application" data-id="${patient.id}">Registrar aplicação</button>
        <button class="secondary-button" data-action="notify" data-id="${patient.id}">Enviar lembrete</button>
      </div>
    </article>
  `;
}

function renderSchedule() {
  const scheduled = [...state.patients]
    .filter(patient => patient.active)
    .sort((a, b) => a.timing.nextDate.localeCompare(b.timing.nextDate));

  els.scheduleList.innerHTML = scheduled.length
    ? scheduled.map(timelineItem).join("")
    : `<p class="empty-state">Sem pacientes ativos.</p>`;
}

function renderLate() {
  const late = state.patients
    .filter(patient => patient.active && patient.timing.status === "atrasado")
    .sort((a, b) => b.timing.delayDays - a.timing.delayDays);

  els.lateList.innerHTML = late.length
    ? late.map(timelineItem).join("")
    : `<p class="empty-state">Nenhum paciente atrasado no momento.</p>`;
}

function timelineItem(patient) {
  const timing = patient.timing;
  return `
    <article class="timeline-item">
      <div>
        <span>${escapeHtml(patient.diagnosis)} · ${escapeHtml(patient.treatedEye)}</span>
        <strong>${escapeHtml(patient.name)}</strong>
        <span>${timing.action} em ${formatDate(timing.nextDate)} · ${statusLabels[timing.status]}</span>
      </div>
      <button class="primary-button" data-action="application" data-id="${patient.id}">Aplicação</button>
    </article>
  `;
}

function renderNotifications() {
  els.notificationsList.innerHTML = state.notifications.length
    ? state.notifications.map(notification => `
        <article class="notification">
          <span>${escapeHtml(notification.channel)} · ${escapeHtml(notification.audience)} · ${new Date(notification.createdAt).toLocaleString("pt-BR")}</span>
          <strong>${escapeHtml(notification.patientName)}</strong>
          <p>${escapeHtml(notification.message)}</p>
        </article>
      `).join("")
    : `<p class="empty-state">Nenhum alerta gerado ainda.</p>`;
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add("visible");
  window.setTimeout(() => els.toast.classList.remove("visible"), 3200);
}

function patientFromForm(form) {
  const data = new FormData(form);
  const protocolType = data.get("protocolType");
  const intervalWeeks = Number(data.get("intervalWeeks") || 6);

  const protocol =
    protocolType === "TE"
      ? { type: "TE", currentIntervalWeeks: intervalWeeks }
      : protocolType === "FIXO"
        ? { type: "FIXO", intervalWeeks }
        : { type: "PRN", reviewIntervalWeeks: intervalWeeks };

  return {
    name: data.get("name"),
    phone: data.get("phone"),
    email: data.get("email"),
    diagnosis: data.get("diagnosis"),
    treatedEye: data.get("treatedEye"),
    medication: data.get("medication"),
    startDate: data.get("startDate") || todayISO(),
    notes: data.get("notes"),
    consentWhatsApp: data.get("consentWhatsApp") === "on",
    consentPush: data.get("consentPush") === "on",
    protocol
  };
}

function applicationFromForm(form) {
  const data = new FormData(form);
  return {
    patientId: data.get("patientId"),
    date: data.get("date"),
    eye: data.get("eye"),
    medication: data.get("medication"),
    response: data.get("response"),
    notes: data.get("notes")
  };
}

function openApplicationDialog(patientId) {
  const patient = state.patients.find(item => item.id === patientId);
  if (!patient) return;

  els.dialogPatientName.textContent = patient.name;
  els.applicationForm.patientId.value = patient.id;
  els.applicationForm.date.value = todayISO();
  els.applicationForm.eye.value = patient.treatedEye === "AO" ? "OD" : patient.treatedEye;
  els.applicationForm.medication.value = patient.medication;
  els.applicationDialog.showModal();
}

async function sendManualNotification(patientId) {
  await api(`/api/patients/${patientId}/notifications`, {
    method: "POST",
    body: JSON.stringify({ channel: "whatsapp", audience: "paciente" })
  });
  showToast("Lembrete simulado com sucesso.");
  await loadState();
}

function setActiveView(viewName) {
  state.activeView = viewName;
  document.querySelectorAll(".tab").forEach(tab => tab.classList.toggle("active", tab.dataset.view === viewName));
  document.querySelectorAll(".view").forEach(view => view.classList.remove("active"));
  document.querySelector(`#${viewName}View`).classList.add("active");
}

document.querySelectorAll(".tab").forEach(tab => {
  tab.addEventListener("click", () => setActiveView(tab.dataset.view));
});

els.patientForm.startDate.value = todayISO();

els.patientForm.addEventListener("submit", async event => {
  event.preventDefault();
  await api("/api/patients", {
    method: "POST",
    body: JSON.stringify(patientFromForm(els.patientForm))
  });
  els.patientForm.reset();
  els.patientForm.startDate.value = todayISO();
  els.patientForm.consentWhatsApp.checked = true;
  showToast("Paciente cadastrado.");
  await loadState();
});

els.applicationForm.addEventListener("submit", async event => {
  event.preventDefault();
  const payload = applicationFromForm(els.applicationForm);
  await api(`/api/patients/${payload.patientId}/applications`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
  els.applicationDialog.close();
  showToast("Aplicação registrada e próxima data recalculada.");
  await loadState();
});

document.body.addEventListener("click", event => {
  const button = event.target.closest("[data-action]");
  if (!button) return;

  const patientId = button.dataset.id;
  if (button.dataset.action === "application") openApplicationDialog(patientId);
  if (button.dataset.action === "notify") sendManualNotification(patientId).catch(error => showToast(error.message));
});

els.searchInput.addEventListener("input", renderPatients);
els.statusFilter.addEventListener("change", renderPatients);

els.runNotificationsButton.addEventListener("click", async () => {
  const payload = await api("/api/notifications/run", {
    method: "POST",
    body: JSON.stringify({ daysAhead: 3 })
  });
  showToast(`${payload.created.length} alerta(s) simulado(s).`);
  await loadState();
  setActiveView("notifications");
});

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  state.deferredInstallPrompt = event;
  els.installButton.hidden = false;
});

els.installButton.addEventListener("click", async () => {
  if (!state.deferredInstallPrompt) return;
  state.deferredInstallPrompt.prompt();
  await state.deferredInstallPrompt.userChoice;
  state.deferredInstallPrompt = null;
  els.installButton.hidden = true;
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/service-worker.js").catch(() => {});
}

loadState().catch(error => showToast(error.message));
