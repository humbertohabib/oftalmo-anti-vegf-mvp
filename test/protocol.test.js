const test = require("node:test");
const assert = require("node:assert/strict");

const {
  nextIntervalForApplication,
  normalizeProtocol
} = require("../server");

test("protocolo T&E estende em 2 semanas quando paciente está seco e estável", () => {
  const patient = {
    protocol: {
      type: "TE",
      currentIntervalWeeks: 6,
      minIntervalWeeks: 4,
      maxIntervalWeeks: 12
    }
  };

  const interval = nextIntervalForApplication(patient, { response: "seca_estavel" });

  assert.equal(interval, 8);
});

test("protocolo T&E reduz em 2 semanas quando há atividade", () => {
  const patient = {
    protocol: {
      type: "TE",
      currentIntervalWeeks: 8,
      minIntervalWeeks: 4,
      maxIntervalWeeks: 12
    }
  };

  const interval = nextIntervalForApplication(patient, { response: "atividade" });

  assert.equal(interval, 6);
});

test("protocolo fixo normaliza intervalo mensal por padrão", () => {
  const protocol = normalizeProtocol({ type: "FIXO" });

  assert.equal(protocol.intervalWeeks, 4);
  assert.equal(protocol.label, "Intervalo fixo mensal");
});

test("protocolo PRN normaliza reavaliação em 4 semanas por padrão", () => {
  const protocol = normalizeProtocol({ type: "PRN" });

  assert.equal(protocol.reviewIntervalWeeks, 4);
  assert.equal(protocol.label, "PRN");
});
