import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashPassword } from '../src/auth/password.js';
import { SimulatedRecoveryMailbox } from '../src/auth/recovery.js';
import { AuthStore } from '../src/auth/store.js';
import { Role } from '../src/constants/roles.js';
import { openDatabase, type Database } from '../src/database.js';
import { createServer } from '../src/index.js';
import { ReportStore } from '../src/models/report.js';

const owner = { id: 'owner', email: 'laura@example.test', role: Role.Guest };
const other = { id: 'other', email: 'otra@example.test', role: Role.Guest };
const oldPassword = 'anterior-para-la-prueba';
const newPassword = '  nueva-para-la-prueba  ';
const lifetimeMs = 1000;
let now: number;
let directory: string;
let store: AuthStore;
let db: Database;
let reports: ReportStore;
let server: Server;
let mailbox: SimulatedRecoveryMailbox;
let base: string;

beforeEach(async () => {
  now = Date.UTC(2026, 10, 30);
  directory = mkdtempSync(join(tmpdir(), 'coordia-password-recovery-'));
  const path = join(directory, 'auth.sqlite');
  store = new AuthStore(path);
  db = openDatabase(path);
  const hash = await hashPassword(oldPassword);
  store.addAccount(owner, hash);
  store.addAccount(other, hash);
  reports = new ReportStore(':memory:');
  mailbox = new SimulatedRecoveryMailbox();
  server = createServer(store, reports, { mailbox, lifetimeMs, now: () => now }).listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected a TCP address');
  base = `http://127.0.0.1:${address.port}/api/auth`;
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  reports.close();
  db.close();
  store.close();
  rmSync(directory, { recursive: true });
});

function post(path: string, body: unknown) {
  return fetch(`${base}/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
}

const request = (email: string) => post('password-reset/request', { email });
const confirm = (token: string, password = newPassword, confirmPassword = password) =>
  post('password-reset/confirm', { token, password, confirmPassword });
const login = (email: string, password: string) => post('login', { email, password });

async function issuedToken() {
  expect((await request(owner.email)).status).toBe(202);
  const message = mailbox.receivedBy(owner.email).at(-1);
  if (!message) throw new Error('Expected a recovery message');
  return new URL(message.link).hash.slice(1);
}

describe('Recuperación de contraseña', () => {
  it('T1 vincula el cambio al titular y permite el acceso con la nueva contraseña exacta', async () => {
    const token = await issuedToken();
    const response = await post('password-reset/confirm', {
      token, password: newPassword, confirmPassword: newPassword, email: other.email,
    });
    expect(response.status).toBe(204);
    expect((await login(owner.email, newPassword)).status).toBe(200);
    expect((await login(owner.email, oldPassword)).status).toBe(401);
    expect((await login(owner.email, newPassword.trim())).status).toBe(401);
    expect((await login(other.email, oldPassword)).status).toBe(200);
    expect((await login(other.email, newPassword)).status).toBe(401);
  });

  it('T2 persiste únicamente el SHA-256 del token junto a su cuenta y caducidad', async () => {
    const token = await issuedToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const rows = db.prepare('SELECT * FROM password_resets').all();
    expect(rows).toEqual([{
      tokenHash: createHash('sha256').update(token).digest('hex'),
      accountId: owner.id,
      expiresAt: now + lifetimeMs,
    }]);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it('T3 rechaza el token justo en el límite de caducidad', async () => {
    const token = await issuedToken();
    now += lifetimeMs;
    const expired = await confirm(token);
    expect(expired.status).toBe(400);
    expect(await expired.json()).toEqual({ error: 'Enlace de recuperación inválido o caducado.' });
    expect((await login(owner.email, oldPassword)).status).toBe(200);
  });

  it('T3 acepta el token antes de caducar y rechaza reutilizarlo', async () => {
    const earlierToken = await issuedToken();
    const token = await issuedToken();
    now += lifetimeMs - 1;
    expect((await confirm(token)).status).toBe(204);
    expect((await confirm(token, 'segunda-clave-para-prueba')).status).toBe(400);
    expect((await confirm(earlierToken, 'segunda-clave-para-prueba')).status).toBe(400);
    expect((await login(owner.email, newPassword)).status).toBe(200);
  });

  it('T3 acepta una sola de dos confirmaciones concurrentes', async () => {
    const token = await issuedToken();
    const passwords = [newPassword, 'segunda-clave-para-prueba'];
    const [first, second] = await Promise.all([confirm(token, passwords[0]), confirm(token, passwords[1])]);
    expect([first.status, second.status].sort()).toEqual([204, 400]);
    const winner = first.status === 204 ? 0 : 1;
    expect((await login(owner.email, passwords[winner])).status).toBe(200);
    expect((await login(owner.email, passwords[1 - winner])).status).toBe(401);
  });

  it('T3 revierte el consumo si SQLite falla al guardar la contraseña', async () => {
    const token = await issuedToken();
    const resetBefore = db.prepare('SELECT * FROM password_resets').all();
    const passwordBefore = store.account(owner.email)?.passwordHash;
    db.exec(`
      CREATE TRIGGER fail_password_update BEFORE UPDATE OF passwordHash ON accounts
      BEGIN
        SELECT RAISE(ABORT, 'fallo de prueba al guardar');
      END;
    `);
    expect((await confirm(token)).status).toBe(503);
    expect(store.account(owner.email)?.passwordHash).toBe(passwordBefore);
    expect(db.prepare('SELECT * FROM password_resets').all()).toEqual(resetBefore);
    db.exec('DROP TRIGGER fail_password_update');
    expect((await confirm(token)).status).toBe(204);
    expect((await login(owner.email, newPassword)).status).toBe(200);
  });

  it('T4 responde igual para correos válidos y entrega el enlace al buzón registrado', async () => {
    const unknown = 'desconocida@example.test';
    const registered = await request(`  ${owner.email.toUpperCase()}  `);
    const unregistered = await request(unknown);
    expect(registered.status).toBe(202);
    expect(unregistered.status).toBe(registered.status);
    const [registeredBody, unregisteredBody] = await Promise.all([registered.text(), unregistered.text()]);
    expect(registeredBody).toBe(unregisteredBody);
    expect(JSON.parse(registeredBody)).toEqual({
      message: 'Si el correo está registrado, recibirás un enlace de recuperación.',
    });
    const [message] = mailbox.receivedBy(owner.email);
    expect(mailbox.receivedBy(owner.email)).toHaveLength(1);
    expect(mailbox.receivedBy(unknown)).toEqual([]);
    expect(mailbox.receivedBy(other.email)).toEqual([]);
    expect(new URL(message.link).hash).toMatch(/^#[A-Za-z0-9_-]{43}$/);
    expect(registeredBody).not.toContain(new URL(message.link).hash.slice(1));
    expect(db.prepare('SELECT * FROM password_resets').all()).toHaveLength(1);
  });

  it('aplica las reglas de contraseña y confirmación antes de consumir el token', async () => {
    const token = await issuedToken();
    expect((await request('correo sin formato')).status).toBe(400);
    expect((await confirm(token, '😀'.repeat(11))).status).toBe(400);
    expect((await confirm(token, ' '.repeat(12))).status).toBe(400);
    expect((await confirm(token, '😀'.repeat(129))).status).toBe(400);
    expect((await confirm(token, newPassword, newPassword.trim())).status).toBe(400);
    expect((await confirm(token, '😀'.repeat(128))).status).toBe(204);
  });
});
