import type { AppSnapshot } from '../shared/types.ts';
import { Icon, StatusGlyph } from './Icon.tsx';
import './peerSidebar.css';

export function PeerSidebar({ peer }: { peer: NonNullable<AppSnapshot['peer']> }) {
  return (
    <details className="peer-sidebar" open>
      <summary>
        <Icon name="chevron" />
        <span className="ellipsis" title={peer.name}>
          {peer.name}
        </span>
        <small>Read only</small>
      </summary>
      {!peer.projects.length && <p>No projects</p>}
      {peer.projects.map((project, index) => (
        <section key={index}>
          <h3 className="ellipsis" title={project.name}>
            {project.name}
          </h3>
          {!project.sessions.length && <p>No sessions</p>}
          {project.sessions.map((session, position) => {
            const status = session.needsInput ? 'needs' : session.running ? 'running' : 'idle';
            return (
              <div className="peer-session" key={position}>
                <StatusGlyph status={status} />
                <span className="ellipsis" title={session.title}>
                  {session.title}
                </span>
                <small>
                  {status === 'needs' ? 'Needs input' : status === 'running' ? 'Running' : 'Idle'}
                  {session.progress !== undefined && ` · ${session.progress}%`}
                </small>
              </div>
            );
          })}
        </section>
      ))}
    </details>
  );
}
