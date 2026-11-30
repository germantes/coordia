import { SimulatedRecoveryMailbox } from './auth/recovery.js';
import { createServer } from './index.js';

if (process.env.NODE_ENV === 'production') throw new Error('El buzón de demo solo se puede usar en local.');

class TerminalMailbox extends SimulatedRecoveryMailbox {
  override deliver(message: Parameters<SimulatedRecoveryMailbox['deliver']>[0]): void {
    console.info(`[Buzón local] ${message.to}\n${message.link}`);
  }
}

const port = Number(process.env.PORT ?? 4000);
createServer(undefined, undefined, { mailbox: new TerminalMailbox() }).listen(port, 'localhost', () => {
  console.info(`API de la demo en http://localhost:${port}`);
});
