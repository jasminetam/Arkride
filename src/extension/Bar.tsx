import { useEffect, useState, useSyncExternalStore } from 'react';
import { Icon } from '../renderer/Icon.tsx';
import type { BrowserActivity } from '../shared/browserActivity.ts';

/** Above the workspace: the tab the agent acts on by default, and whether it may. */
export function Bar({ activity }: { activity: BrowserActivity | null }) {
  const { subscribe, controlOn, setControl, tabs } = window.arkride.browser!;
  const on = useSyncExternalStore(subscribe, controlOn);
  const openTabs = useSyncExternalStore(subscribe, tabs);
  const current = openTabs.find(tab => tab.current);
  const other = activity?.tabId !== undefined && activity.tabId !== current?.id;
  const target = other ? openTabs.find(tab => tab.id === activity.tabId) : undefined;
  const [inTab, setInTab] = useState(true);
  useEffect(() => {
    void chrome.tabs.getCurrent().then(tab => setInTab(!!tab));
  }, []);

  return (
    <header className="bar">
      <div className="bar-site" title={current?.title}>
        <Icon name="globe" />
        <span className="ellipsis">{current ? new URL(current.url).hostname : 'No current tab'}</span>
      </div>
      <label title="Lets Arkride's agents see and control the tabs of this browser">
        <input type="checkbox" role="switch" checked={on} onChange={event => setControl(event.target.checked)} />
        Page control
      </label>
      {!inTab && (
        <button className="icon-button" aria-label="Open in tab" title="Open in tab" onClick={() => void chrome.runtime.openOptionsPage()}>
          <Icon name="external" />
        </button>
      )}
      {on && activity && (
        <div className="bar-activity">
          <div role="status">
            {other && (
              <div className="ellipsis faint" title={target?.title}>
                Other tab{target && ` · ${new URL(target.url).hostname}`}
              </div>
            )}
            {activity.label}
          </div>
          <button title="Turn off page control" onClick={() => setControl(false)}>
            <Icon name="stop" />
            Stop
          </button>
        </div>
      )}
    </header>
  );
}
