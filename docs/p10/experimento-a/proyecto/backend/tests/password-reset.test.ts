import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import { PasswordResetMailbox } from '../src/auth/reset-mailbox.js';
import { AuthStore } from '../src/auth/store.js';
import { createServer } from '../src/index.js';
import { ReportStore } from '../src/models/report.js';
import { NEW_PASSWORD_ERROR } from '../src/validation/auth.js';

const email = 'laura@example.test';
const oldPassword = 'primera contraseña completa';
const password = '  segunda contraseña completa  ';
let store: AuthStore;
let reports: ReportStore;
let mailbox: PasswordResetMailbox;
let server: Server;
let base: string;

beforeEach(async () => {
  store = new AuthStore(':memory:');
  reports = new ReportStore(':memory:');
  mailbox = new PasswordResetMailbox();
  server = createServer(store, reports, mailbox).listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Servidor de pruebas sin puerto TCP');
  base = `http://127.0.0.1:${address.port}/api/auth`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  reports.close();
  store.close();
});

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return fetch(`${base}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

async function register() {
  const response = await post('register', {
    displayName: 'Laura', email, password: oldPassword, confirmPassword: oldPassword,
  });
  expect(response.status).toBe(201);
}

async function requestToken() {
  expect((await post('forgot-password', { email })).status).toBe(202);
  const message = mailbox.latestFor(email);
  if (!message) throw new Error('El buzón no recibió el enlace');
  const link = new URL(message.link);
  expect(link.pathname).toBe('/reset-password');
  expect(link.search).toBe('');
  const token = new URLSearchParams(link.hash.slice(1)).get('token');
  if (!token) throw new Error('El enlace no contiene el token');
  return token;
}

function reset(token: string) {
  return post('reset-password', { token, password, confirmPassword: password });
}

it('returns the same response for existing and unknown emails and sends mail only to the account', async () => {
  await register();
  const known = await post('forgot-password', { email: ' Laura@Example.Test ' });
  const unknown = await post('forgot-password', { email: 'otra@example.test' });

  expect(known.status).toBe(202);
  expect(unknown.status).toBe(202);
  expect(await known.json()).toEqual({ message: 'Si el correo está registrado, recibirás un enlace de recuperación.' });
  expect(await unknown.json()).toEqual({ message: 'Si el correo está registrado, recibirás un enlace de recuperación.' });
  expect(mailbox.latestFor('otra@example.test')).toBeUndefined();
  expect(mailbox.latestFor(email)?.to).toBe(email);

  const invalid = await post('forgot-password', { email: 'correo inválido' });
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toMatchObject({ fields: { email: 'Introduce un correo electrónico válido.' } });
});

it('changes credentials, invalidates the prior session and consumes the link', async () => {
  await register();
  const session = await post('login', { email, password: oldPassword });
  expect(session.status).toBe(200);
  const cookie = session.headers.get('set-cookie')?.split(';')[0];
  if (!cookie) throw new Error('El inicio de sesión no devolvió una cookie');

  const token = await requestToken();
  const changed = await reset(token);
  expect(changed.status).toBe(204);
  expect(await changed.text()).toBe('');

  expect((await post('refresh', {}, { Cookie: cookie })).status).toBe(401);
  expect((await post('login', { email, password: oldPassword })).status).toBe(401);
  expect((await post('login', { email, password: password.trim() })).status).toBe(401);
  expect((await post('login', { email, password })).status).toBe(200);
  expect((await reset(token)).status).toBe(400);
});

it('applies the account password rules and keeps the link available after validation errors', async () => {
  await register();
  const token = await requestToken();

  for (const invalidPassword of ['corta', ' '.repeat(12), '🐈'.repeat(129)]) {
    const response = await post('reset-password', { token, password: invalidPassword, confirmPassword: invalidPassword });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ fields: { password: NEW_PASSWORD_ERROR } });
  }

  const mismatched = await post('reset-password', { token, password, confirmPassword: password.trim() });
  expect(mismatched.status).toBe(400);
  expect(await mismatched.json()).toMatchObject({ fields: { confirmPassword: 'Las contraseñas no coinciden.' } });

  const missing = await post('reset-password', { token, password });
  expect(missing.status).toBe(400);
  expect(await missing.json()).toMatchObject({ fields: { confirmPassword: 'Las contraseñas no coinciden.' } });
  expect((await reset(token)).status).toBe(204);
});

it('invalidates the previous link when issuing a replacement', async () => {
  await register();
  const previous = await requestToken();
  const latest = await requestToken();

  expect(latest).not.toBe(previous);
  expect((await reset(previous)).status).toBe(400);
  expect((await reset(latest)).status).toBe(204);
});

it('rejects an expired link and preserves the password', async () => {
  await register();
  const token = await requestToken();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 30 * 60 * 1000);
  try {
    const response = await reset(token);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Enlace de recuperación inválido o caducado.' });
  } finally {
    clock.mockRestore();
  }
  expect((await post('login', { email, password: oldPassword })).status).toBe(200);
});

it('allows one change when the same token is presented in parallel', async () => {
  await register();
  const token = await requestToken();
  const responses = await Promise.all([reset(token), reset(token)]);
  expect(responses.map((response) => response.status).sort()).toEqual([204, 400]);
  expect((await post('login', { email, password })).status).toBe(200);
});
