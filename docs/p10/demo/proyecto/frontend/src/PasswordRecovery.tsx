import React, { type FormEvent, useState } from 'react';
import { accountRequest } from './session.js';

type Status = { kind: 'ready' | 'sending' | 'done' } | { kind: 'error'; message: string };

export default function PasswordRecovery({ action }: { action: 'request' | 'confirm' }) {
  const [token] = useState(() => action === 'confirm' ? window.location.hash.slice(1) : '');
  const [status, setStatus] = useState<Status>({ kind: 'ready' });
  const confirm = action === 'confirm';
  const missingToken = confirm && !token;
  const busy = status.kind === 'sending';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || missingToken || status.kind === 'done') return;
    const form = event.currentTarget;
    const data = new FormData(form);
    if (confirm) data.set('token', token);
    setStatus({ kind: 'sending' });
    try {
      await accountRequest(confirm ? 'password-reset/confirm' : 'password-reset/request', data);
      form.reset();
      if (confirm) window.history.replaceState(null, '', window.location.pathname);
      setStatus({ kind: 'done' });
    } catch (cause) {
      setStatus({ kind: 'error', message: cause instanceof TypeError ? 'No se pudo conectar con el servidor.' :
        cause instanceof Error ? cause.message : 'No se pudo completar la operación.' });
    }
  }

  return (
    <main className="report-form account recovery" aria-labelledby="recovery-title">
      <h1 id="recovery-title">{confirm ? 'Elige una contraseña nueva' : 'Recuperar contraseña'}</h1>
      {missingToken ? (
        <p role="alert">Abre el enlace completo o <a href="/recuperar-contrasena">solicita otro</a>.</p>
      ) : status.kind === 'done' ? (
        <p role="status">{confirm ? 'Contraseña actualizada. Ya puedes iniciar sesión.' :
          'Si el correo está registrado, recibirás un enlace de recuperación.'}</p>
      ) : (
        <form onSubmit={submit}>
          <fieldset disabled={busy}>
            {confirm ? (
              <>
                <div className="field">
                  <label htmlFor="recovery-password">Nueva contraseña</label>
                  <input id="recovery-password" name="password" type="password" autoComplete="new-password"
                    aria-describedby="recovery-help" required />
                  <p id="recovery-help" className="field-help">Entre 12 y 128 caracteres.</p>
                </div>
                <div className="field">
                  <label htmlFor="recovery-confirm">Confirmar contraseña</label>
                  <input id="recovery-confirm" name="confirmPassword" type="password" autoComplete="new-password" required />
                </div>
              </>
            ) : (
              <div className="field">
                <label htmlFor="recovery-email">Correo electrónico</label>
                <input id="recovery-email" name="email" type="email" autoComplete="email" maxLength={254} required />
              </div>
            )}
            <button className="submit-button">{confirm ? 'Cambiar contraseña' : 'Solicitar enlace'}</button>
          </fieldset>
          {status.kind === 'error' && <p className="error-banner" role="alert">{status.message}</p>}
        </form>
      )}
      {confirm && status.kind === 'error' && <p><a href="/recuperar-contrasena">Solicitar otro enlace</a></p>}
      <p><a href="/">Volver a iniciar sesión</a></p>
    </main>
  );
}
