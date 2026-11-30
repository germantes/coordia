import { randomBytes } from 'node:crypto';
import { hashPassword } from './password.js';
import type { AuthStore } from './store.js';

interface RecoveryMessage {
  readonly to: string;
  readonly link: string;
}

export class SimulatedRecoveryMailbox {
  private readonly messages: RecoveryMessage[] = [];

  deliver(message: RecoveryMessage): void {
    this.messages.push(message);
  }

  receivedBy(email: string): RecoveryMessage[] {
    return this.messages.filter((message) => message.to === email);
  }
}

export interface PasswordRecoveryOptions {
  mailbox?: SimulatedRecoveryMailbox;
  lifetimeMs?: number;
  now?: () => number;
}

export class PasswordRecovery {
  private readonly lifetimeMs: number;
  private readonly linkBase: URL;
  private readonly mailbox: SimulatedRecoveryMailbox;
  private readonly now: () => number;

  constructor(private readonly store: AuthStore, options: PasswordRecoveryOptions = {}) {
    const lifetimeMs = options.lifetimeMs ?? Number(process.env.PASSWORD_RESET_TTL_MS ?? 15 * 60 * 1000);
    if (!Number.isSafeInteger(lifetimeMs) || lifetimeMs <= 0) {
      throw new Error('PASSWORD_RESET_TTL_MS debe ser un entero positivo');
    }
    this.lifetimeMs = lifetimeMs;
    this.mailbox = options.mailbox ?? new SimulatedRecoveryMailbox();
    this.now = options.now ?? Date.now;
    const origin = process.env.PASSWORD_RESET_ORIGIN ?? process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173';
    this.linkBase = new URL('/restablecer-contrasena', origin);
  }

  request(email: string): void {
    const token = randomBytes(32).toString('base64url');
    const now = this.now();
    const to = this.store.addPasswordReset({ email, token, now, expiresAt: now + this.lifetimeMs });
    if (!to) return;
    const link = new URL(this.linkBase);
    link.hash = token;
    this.mailbox.deliver({ to, link: link.href });
  }

  async confirm(token: string, password: string): Promise<boolean> {
    if (!this.store.hasPasswordReset(token, this.now())) return false;
    const passwordHash = await hashPassword(password);
    return this.store.redeemPasswordReset({ token, passwordHash, now: this.now });
  }
}
