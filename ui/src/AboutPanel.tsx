import { useState } from 'react';
import { request } from './api';

interface About { version: string; source_revision: string; license: string; notices: string }
function readAbout(value: unknown): About {
  const row = value as Partial<About> | null;
  if (!row || typeof row.version !== 'string' || row.version.length > 40 || typeof row.source_revision !== 'string' || row.source_revision.length > 80 ||
      typeof row.license !== 'string' || row.license.length > 80 || typeof row.notices !== 'string' || row.notices.length > 262_144) {
    throw new Error('App information could not be read.');
  }
  return { version: row.version, source_revision: row.source_revision, license: row.license, notices: row.notices };
}

/** Version, source revision and third-party notices for the installed mobile app. */
export function AboutPanel() {
  const [about, setAbout] = useState<About | null>(null);
  const [problem, setProblem] = useState('');
  async function load(open: boolean) {
    if (!open || about) return;
    try { setAbout(readAbout(await request('/api/about'))); setProblem(''); }
    catch { setProblem('App information is unavailable.'); }
  }
  return <details className="developer-request-preview" onToggle={event => void load(event.currentTarget.open)}>
    <summary>About and licenses</summary>
    {problem && <p role="alert">{problem}</p>}
    {about && <>
      <p>My Rivian Data {about.version} · source revision {about.source_revision} · {about.license}. Independent community project, not affiliated with Rivian.</p>
      <pre className="developer-stream-json" tabIndex={0}>{about.notices}</pre>
    </>}
  </details>;
}
