import { useEffect, useRef } from 'react';
import type { CompanionDock } from '../shared/companion.ts';
import { Icon } from './Icon.tsx';
import { menuHandlers } from './Menu.tsx';

export type DesktopMode = CompanionDock | 'focus';
interface MenuProps {
  sessionsOpen: boolean;
  explore: boolean;
  reduced: boolean;
  toggleExplore: () => void;
  mode: DesktopMode;
  change: (mode: DesktopMode) => void;
  prompt: () => void;
  crew: () => void;
}

export function CompanionMenu({ mode, change, prompt, crew, sessionsOpen, explore, reduced, toggleExplore }: MenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const menu = ref.current!;
    function show(event: MouseEvent) {
      event.preventDefault();
      if (!(event.target instanceof Element && event.target.closest('.creature, .bubble, .menu, .sessions:not(.quick-prompt)'))) return;
      menu.showPopover();
      const gap = 8;
      const height = menu.offsetHeight;
      const top = event.clientY + height + gap <= innerHeight ? event.clientY : event.clientY - height;
      menu.style.left = `${Math.max(gap, Math.min(event.clientX, innerWidth - menu.offsetWidth - gap))}px`;
      menu.style.top = `${Math.max(gap, Math.min(top, innerHeight - height - gap))}px`;
      menu.querySelector('button')!.focus();
      window.companion?.editing(true);
    }
    const dismiss = () => menu.hidePopover();
    document.addEventListener('contextmenu', show);
    window.addEventListener('blur', dismiss);
    return () => {
      document.removeEventListener('contextmenu', show);
      window.removeEventListener('blur', dismiss);
    };
  }, []);

  return (
    <div
      ref={ref}
      className="popover menu companion-menu"
      popover="auto"
      role="menu"
      aria-label="Companion actions"
      style={{ positionArea: 'none', positionTryFallbacks: 'none', margin: 0 }}
      {...menuHandlers}
      onToggle={event => {
        // Light dismissal can move focus straight into a session editor.
        if (event.newState === 'closed' && !document.querySelector('.crew-panel, .quick-prompt') && !(document.activeElement instanceof HTMLTextAreaElement)) window.companion?.editing(false);
      }}
    >
      <button role="menuitem" onClick={() => window.companion?.open()}>
        <Icon name="external" /> Open Arkride
      </button>
      {!sessionsOpen && (
        <>
          <button role="menuitem" onClick={prompt}>
            <Icon name="edit" /> Quick prompt
          </button>
          <button role="menuitem" onClick={crew}>
            <Icon name="account" /> My crew
          </button>
          <hr />
          <button
            role="menuitemcheckbox"
            aria-checked={explore}
            disabled={!explore && reduced}
            onClick={toggleExplore}
            title={reduced ? 'Desktop exploration pauses when reduced motion is on' : undefined}
          >
            <Icon name="globe" />
            {explore ? 'Call pets home' : 'Explore desktop'}
            {reduced ? <span className="faint">Reduced motion</span> : explore ? <Icon name="check" /> : mode !== 'free' && <span className="faint">When free</span>}
          </button>
          {(['focus', 'pocket', 'window'] as const).map(item => (
            <button key={item} role="menuitemradio" aria-checked={mode === item} onClick={() => change(item)}>
              <Icon name={item === 'focus' ? 'collapse' : item === 'pocket' ? 'archive' : 'pin'} />
              {item === 'focus' ? 'Focus mode' : item === 'pocket' ? 'Pocket mode' : 'Perch on Arkride'}
              {mode === item && <Icon name="check" />}
            </button>
          ))}
          {mode !== 'free' && (
            <button role="menuitem" onClick={() => change('free')}>
              <Icon name="undo" /> Restore companion
            </button>
          )}
          <hr />
        </>
      )}
      <button role="menuitem" onClick={() => window.companion?.hide()}>
        <Icon name="close" /> Hide companion
      </button>
    </div>
  );
}
