import React, { useEffect, useRef, useState } from 'react';
import { Session, SessionExpired } from './session.js';

const ORG_ROLES = new Set(['admin', 'dev', 'qa', 'po']);

const categories = [
  ['infrastructure', 'Infraestructura'],
  ['safety', 'Seguridad'],
  ['accessibility', 'Accesibilidad'],
  ['environment', 'Medio ambiente'],
  ['other', 'Otro'],
] as const;

const criticalityLabels: Record<string, string> = {
  low: 'Baja',
  medium: 'Media',
  high: 'Alta',
  critical: 'Crítica',
};

interface OrgReport {
  id: string;
  category: string;
  description: string;
  createdAt?: string;
}

interface ClassificationView {
  promptVersion: 'initial' | 'improved';
  rules: { incidentType: string; label: string; criticality: string };
  suggestion: {
    source: 'ai' | 'rules';
    fallback: boolean;
    incidentType: string;
    label: string;
    criticality: string;
    reason: string;
  };
}

type PanelState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: ClassificationView };

function isOrgReport(item: unknown): item is OrgReport {
  if (!item || typeof item !== 'object') return false;
  const record = item as { id?: unknown; category?: unknown; description?: unknown; createdAt?: unknown };
  return typeof record.id === 'string' && typeof record.category === 'string' && typeof record.description === 'string';
}

function categoryLabel(category: string) {
  return categories.find(([value]) => value === category)?.[1] ?? category;
}

function criticalityLabel(value: string) {
  return criticalityLabels[value] ?? value;
}

export default function OrgReportReview({ session, onExpire }: { session: Session; onExpire: () => void }) {
  const orgMember = ORG_ROLES.has(session.accessRole() ?? '');
  const [reports, setReports] = useState<OrgReport[]>([]);
  const [listError, setListError] = useState('');
  const [loadingList, setLoadingList] = useState(orgMember);
  const [promptVersion, setPromptVersion] = useState<'initial' | 'improved'>('improved');
  const [panels, setPanels] = useState<Record<string, PanelState>>({});
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  useEffect(() => {
    if (!orgMember) return undefined;
    let cancelled = false;
    setLoadingList(true);
    setListError('');
    session.request('/api/reports', { method: 'GET' })
      .then(async (response) => {
        const body: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          const message = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
            ? body.error
            : 'No se pudieron cargar los reportes del organismo.';
          throw new Error(message);
        }
        if (!Array.isArray(body)) throw new Error('No se pudieron cargar los reportes del organismo.');
        if (!cancelled) {
          const visible = body.filter(isOrgReport);
          visible.sort((first, second) => String(second.createdAt ?? '').localeCompare(String(first.createdAt ?? '')));
          setReports(visible);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (error instanceof SessionExpired) {
          onExpireRef.current();
          return;
        }
        const message = error instanceof TypeError
          ? 'No se pudo conectar con el servidor.'
          : error instanceof Error ? error.message : 'No se pudieron cargar los reportes del organismo.';
        setListError(message);
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });
    return () => {
      cancelled = true;
    };
  }, [orgMember, session]);

  if (!orgMember) return null;

  async function requestSuggestion(reportId: string) {
    setPanels((current) => ({ ...current, [reportId]: { status: 'loading' } }));
    try {
      const response = await session.request(
        `/api/reports/${encodeURIComponent(reportId)}/ai-classification?prompt=${promptVersion}`,
        { method: 'GET' },
      );
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
          ? body.error
          : 'No se pudo obtener la sugerencia.';
        throw new Error(message);
      }
      setPanels((current) => ({ ...current, [reportId]: { status: 'ready', data: body as ClassificationView } }));
    } catch (error) {
      if (error instanceof SessionExpired) {
        onExpire();
        return;
      }
      const message = error instanceof TypeError
        ? 'No se pudo conectar con el servidor.'
        : error instanceof Error ? error.message : 'No se pudo obtener la sugerencia.';
      setPanels((current) => ({
        ...current,
        [reportId]: { status: 'error', message },
      }));
    }
  }

  return (
    <section className="org-review" aria-labelledby="org-review-heading">
      <div className="nearby-heading-row">
        <div>
          <p className="eyebrow">REVISIÓN DEL ORGANISMO</p>
          <h2 id="org-review-heading">Sugerencia de clasificación</h2>
          <p className="intro-copy">
            Pide una sugerencia sobre un reporte. No cambia el aviso ni los destinatarios: la decisión sigue siendo de QA o del responsable.
          </p>
        </div>
      </div>

      <div className="field prompt-field">
        <label htmlFor="ai-prompt-version">Versión del prompt</label>
        <select
          id="ai-prompt-version"
          className="prompt-select"
          value={promptVersion}
          onChange={(event) => setPromptVersion(event.target.value === 'initial' ? 'initial' : 'improved')}
        >
          <option value="improved">Mejorado</option>
          <option value="initial">Inicial</option>
        </select>
        <p className="field-help">Sirve para comparar las dos redacciones. Por defecto se usa la mejorada.</p>
      </div>

      {listError && <div className="error-banner" role="alert">{listError}</div>}
      {loadingList && <p role="status">Cargando reportes…</p>}
      {!loadingList && !listError && reports.length === 0 && (
        <div className="empty-nearby">No hay reportes visibles para tu organismo.</div>
      )}

      <div className="nearby-list">
        {reports.map((report) => {
          const panel = panels[report.id] ?? { status: 'idle' };
          return (
            <article className="nearby-card" key={report.id}>
              <div className="nearby-card-meta">
                <span>{categoryLabel(report.category)}</span>
                <span>{report.id}</span>
              </div>
              <p className="nearby-description">{report.description}</p>
              <button
                className="submit-button ai-button"
                type="button"
                disabled={panel.status === 'loading'}
                onClick={() => requestSuggestion(report.id)}
              >
                {panel.status === 'loading' ? 'Consultando…' : 'Pedir sugerencia de IA'}
              </button>
              {panel.status === 'error' && <div className="error-banner nearby-message" role="alert">{panel.message}</div>}
              {panel.status === 'ready' && (
                <div className={`ai-result${panel.data.suggestion.fallback ? ' ai-fallback' : ''}`} role="status">
                  <dl>
                    <dt>Tipo sugerido</dt>
                    <dd>{panel.data.suggestion.label} ({panel.data.suggestion.incidentType})</dd>
                    <dt>Criticidad</dt>
                    <dd>{criticalityLabel(panel.data.suggestion.criticality)}</dd>
                    <dt>Motivo</dt>
                    <dd>{panel.data.suggestion.reason}</dd>
                    <dt>Tipo según las reglas</dt>
                    <dd>{panel.data.rules.label} ({panel.data.rules.incidentType})</dd>
                  </dl>
                  <p className="field-help">
                    {panel.data.suggestion.fallback
                      ? `Reserva por reglas con el prompt ${panel.data.promptVersion === 'initial' ? 'inicial' : 'mejorado'}. La sugerencia del modelo no se ha aplicado.`
                      : `Sugerencia del modelo con el prompt ${panel.data.promptVersion === 'initial' ? 'inicial' : 'mejorado'}. No se ha aplicado al enrutado.`}
                  </p>
                </div>
              )}
            </article>
          );
        })}
      </div>
      <p className="nearby-privacy">Al modelo solo se envían la categoría y la descripción. La clave de la API no sale del servidor.</p>
    </section>
  );
}
