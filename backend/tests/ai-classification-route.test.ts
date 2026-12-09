import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { AuthStore } from '../src/auth/store.js';
import { issueAccessToken } from '../src/routes/auth.js';
import { createServer } from '../src/index.js';
import { Role } from '../src/constants/roles.js';
import { ReportStore } from '../src/models/report.js';
import { DEEPSEEK_CHAT_COMPLETIONS_URL } from '../src/ai/deepseek-client.js';

const reportStore = new ReportStore(':memory:');
const authStore = new AuthStore(':memory:');
let server: Server;
let baseUrl: string;
const secret = 'clave-de-prueba-coordia';
const savedKey = process.env.DEEPSEEK_API_KEY;
const savedPrompt = process.env.AI_PROMPT_VERSION;

const malaga = { latitude: 36.7213, longitude: -4.4214 };
const botellon = {
  category: 'safety',
  description: 'Unos jóvenes están haciendo botellón en la plaza',
  location: malaga,
};

function tokenForRole(role: Role, id: string, organizationId = 'org-malaga') {
  const user = { id, email: `${id}@example.test`, role, organizationId };
  const session = authStore.createSession(user);
  return issueAccessToken(session.sid, user);
}

beforeAll(async () => {
  await new Promise<void>((resolve) => {
    server = createServer(authStore, reportStore).listen(0, '127.0.0.1', () => {
      const address = server.address() as AddressInfo;
      baseUrl = `http://127.0.0.1:${address.port}`;
      resolve();
    });
  });
});

beforeEach(() => {
  delete process.env.DEEPSEEK_API_KEY;
  delete process.env.AI_PROMPT_VERSION;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

afterAll(async () => {
  if (savedKey === undefined) delete process.env.DEEPSEEK_API_KEY;
  else process.env.DEEPSEEK_API_KEY = savedKey;
  if (savedPrompt === undefined) delete process.env.AI_PROMPT_VERSION;
  else process.env.AI_PROMPT_VERSION = savedPrompt;
  if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  reportStore.close();
  authStore.close();
});

function stubDeepSeek(handler: (init: RequestInit) => Response | Promise<Response>) {
  const realFetch = globalThis.fetch.bind(globalThis);
  const calls: RequestInit[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith(DEEPSEEK_CHAT_COMPLETIONS_URL)) {
      calls.push(init ?? {});
      return handler(init ?? {});
    }
    return realFetch(input, init);
  });
  return calls;
}

async function createReport(token: string, body: Record<string, unknown> = botellon) {
  const response = await fetch(`${baseUrl}/api/reports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
  return await response.json() as { id: string; description: string; urgent?: boolean };
}

describe('GET /api/reports/:id/ai-classification', () => {
  it('exige sesión y no está disponible para ciudadanos', async () => {
    const author = tokenForRole(Role.Guest, 'ciudadano-autor');
    const report = await createReport(author);
    const anonymous = await fetch(`${baseUrl}/api/reports/${report.id}/ai-classification`);
    expect(anonymous.status).toBe(401);

    const citizen = await fetch(`${baseUrl}/api/reports/${report.id}/ai-classification`, {
      headers: { Authorization: `Bearer ${author}` },
    });
    expect(citizen.status).toBe(403);
    expect(await citizen.json()).toMatchObject({ error: 'La clasificación asistida no está disponible para ciudadanos' });
  });

  it('oculta reportes de otro organismo y los que no existen', async () => {
    const author = tokenForRole(Role.Guest, 'autor-org', 'org-malaga');
    const report = await createReport(author);
    const outsider = await fetch(`${baseUrl}/api/reports/${report.id}/ai-classification`, {
      headers: { Authorization: `Bearer ${tokenForRole(Role.QA, 'qa-otro', 'org-otra')}` },
    });
    expect(outsider.status).toBe(404);

    const missing = await fetch(`${baseUrl}/api/reports/no-existe/ai-classification`, {
      headers: { Authorization: `Bearer ${tokenForRole(Role.Admin, 'admin-lectura', 'org-malaga')}` },
    });
    expect(missing.status).toBe(404);
  });

  it('deja consultar a qa, po, dev y admin sin aplicar la sugerencia al reporte', async () => {
    const author = tokenForRole(Role.Guest, 'autor-visible', 'org-malaga');
    const report = await createReport(author);
    const before = reportStore.findByPk(report.id);
    const summaryBefore = reportStore.distribution.getSummary(report.id);

    for (const token of [
      tokenForRole(Role.QA, 'qa-malaga', 'org-malaga'),
      tokenForRole(Role.PO, 'po-malaga', 'org-malaga'),
      tokenForRole(Role.Admin, 'admin-malaga', 'org-malaga'),
    ]) {
      const response = await fetch(`${baseUrl}/api/reports/${report.id}/ai-classification`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await response.json() as {
        rules: { incidentType: string };
        suggestion: { fallback: boolean; fallbackReason: string; incidentType: string };
      };
      expect(response.status).toBe(200);
      expect(body.rules.incidentType).toBe('urban_fire');
      expect(body.suggestion).toMatchObject({
        fallback: true,
        fallbackReason: 'missing_api_key',
        incidentType: 'urban_fire',
        source: 'rules',
      });
      expect(JSON.stringify(body)).not.toContain('DEEPSEEK');
    }

    expect(reportStore.findByPk(report.id)).toEqual(before);
    expect(reportStore.distribution.getSummary(report.id)?.incidentType).toBe(summaryBefore?.incidentType);

    const devAuthor = tokenForRole(Role.Dev, 'dev-malaga', 'org-dev');
    const devReport = await createReport(devAuthor, botellon);
    const devRead = await fetch(`${baseUrl}/api/reports/${devReport.id}/ai-classification`, {
      headers: { Authorization: `Bearer ${devAuthor}` },
    });
    expect(devRead.status).toBe(200);

    const production = reportStore.create({
      ...botellon,
      ownerId: 'dev-malaga',
      organizationId: 'org-dev',
      environment: 'production',
      status: 'pending',
    });
    const hidden = await fetch(`${baseUrl}/api/reports/${production.id}/ai-classification`, {
      headers: { Authorization: `Bearer ${devAuthor}` },
    });
    expect(hidden.status).toBe(404);
  });

  it('rechaza una versión de prompt desconocida y acepta la inicial', async () => {
    const author = tokenForRole(Role.Guest, 'autor-prompt', 'org-prompt');
    const report = await createReport(author);
    const qa = tokenForRole(Role.QA, 'qa-prompt', 'org-prompt');
    const invalid = await fetch(`${baseUrl}/api/reports/${report.id}/ai-classification?prompt=libre`, {
      headers: { Authorization: `Bearer ${qa}` },
    });
    expect(invalid.status).toBe(400);

    const repeated = await fetch(`${baseUrl}/api/reports/${report.id}/ai-classification?prompt=initial&prompt=improved`, {
      headers: { Authorization: `Bearer ${qa}` },
    });
    expect(repeated.status).toBe(400);

    const initial = await fetch(`${baseUrl}/api/reports/${report.id}/ai-classification?prompt=initial`, {
      headers: { Authorization: `Bearer ${qa}` },
    });
    expect(initial.status).toBe(200);
    expect(await initial.json()).toMatchObject({ promptVersion: 'initial', suggestion: { fallback: true } });
  });

  it('no llama a DeepSeek al crear un reporte', async () => {
    const calls = stubDeepSeek(() => {
      throw new Error('La creación no debe clasificar con IA');
    });
    const author = tokenForRole(Role.Guest, 'autor-sin-ia', 'org-sin-ia');
    const report = await createReport(author);
    expect(report.id).toBeTypeOf('string');
    expect(calls).toHaveLength(0);
  });

  it('devuelve la sugerencia junto a las reglas y no envía identificadores ni la clave', async () => {
    process.env.DEEPSEEK_API_KEY = secret;
    const calls = stubDeepSeek(() => Response.json({
      choices: [{ message: { content: JSON.stringify({
        incidentType: 'unclassified',
        criticality: 'low',
        reason: 'Es una molestia de convivencia, no una emergencia de la matriz.',
      }) } }],
    }));
    const author = tokenForRole(Role.Guest, 'autor-modelo', 'org-secreta-no-enviar');
    const created = await createReport(author, {
      ...botellon,
      urgent: true,
    });
    const before = reportStore.findByPk(created.id);
    const qa = tokenForRole(Role.QA, 'qa-modelo', 'org-secreta-no-enviar');
    const response = await fetch(`${baseUrl}/api/reports/${created.id}/ai-classification?prompt=improved`, {
      headers: { Authorization: `Bearer ${qa}` },
    });
    const body = await response.json() as {
      suggestion: { source: string; incidentType: string; criticality: string; reason: string; fallback: boolean };
      rules: { incidentType: string; criticality: string };
    };

    expect(response.status).toBe(200);
    expect(body.rules).toMatchObject({ incidentType: 'urban_fire', criticality: 'critical' });
    expect(body.suggestion).toMatchObject({
      source: 'ai',
      fallback: false,
      incidentType: 'unclassified',
      criticality: 'low',
    });
    expect(JSON.stringify(body)).not.toContain(secret);
    expect(reportStore.findByPk(created.id)).toEqual(before);
    expect(reportStore.distribution.getSummary(created.id)?.incidentType).toBe('urban_fire');

    expect(calls).toHaveLength(1);
    const payload = String(calls[0].body);
    const headers = new Headers(calls[0].headers);
    expect(headers.get('Authorization')).toBe(`Bearer ${secret}`);
    expect(payload).not.toContain(secret);
    expect(payload).not.toContain(created.id);
    expect(payload).not.toContain('org-secreta-no-enviar');
    expect(payload).not.toContain('autor-modelo@example.test');
    expect(payload).not.toContain(String(malaga.latitude));
    expect(payload).toContain(botellon.description);
    expect(payload).not.toContain('"category":');
  });

  it('no consulta el modelo si la descripción guardada no es válida', async () => {
    process.env.DEEPSEEK_API_KEY = secret;
    const calls = stubDeepSeek(() => Response.json({ choices: [] }));
    const stored = reportStore.create({
      category: 'safety',
      description: 'corto',
      organizationId: 'org-corta',
      ownerId: 'autor-corto',
      status: 'pending',
      location: malaga,
    });
    const response = await fetch(`${baseUrl}/api/reports/${stored.id}/ai-classification`, {
      headers: { Authorization: `Bearer ${tokenForRole(Role.QA, 'qa-corta', 'org-corta')}` },
    });
    expect(response.status).toBe(422);
    expect(calls).toHaveLength(0);
  });

  it('usa la urgencia solo para las reglas de un bache', async () => {
    const author = tokenForRole(Role.Guest, 'autor-bache', 'org-bache');
    const urgent = await createReport(author, {
      category: 'infrastructure',
      description: 'Hay un bache enorme',
      location: malaga,
      urgent: true,
    });
    const response = await fetch(`${baseUrl}/api/reports/${urgent.id}/ai-classification`, {
      headers: { Authorization: `Bearer ${tokenForRole(Role.PO, 'po-bache', 'org-bache')}` },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      rules: { incidentType: 'structural_collapse', criticality: 'high' },
      suggestion: { fallback: true, incidentType: 'structural_collapse', source: 'rules' },
    });
  });
});
