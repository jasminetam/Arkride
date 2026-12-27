import type { QuotaAccount } from '../shared/types.ts';
import { accountHint, identityText, planName } from './accounts.ts';
import { Icon } from './Icon.tsx';

interface Props {
  name: string;
  siblings: QuotaAccount[];
  disabled: string[];
  onToggle: (key: string, enabled: boolean, account?: QuotaAccount) => void;
}

export function AccountSwitches({ name, siblings, disabled, onToggle }: Props) {
  const missing = disabled.filter(key => !siblings.some(account => account.key === key));
  const isOff = (account: QuotaAccount) => !!account.key && disabled.includes(account.key);
  const allOff = siblings.length ? siblings.every(isOff) : missing.length > 0;
  return (
    <>
      {siblings.map(account => (
        <label key={account.id} className="check account-entry" data-enabled={!isOff(account)} title={account.identity && identityText(account.identity)}>
          <Icon name="account" />
          <span className="spacer">
            {accountHint(account, siblings)}
            {!account.key && <small>omp can’t distinguish this account, so it stays on.</small>}
          </span>
          {account.plan && <span className="settings-tag">{planName(account.plan)}</span>}
          <input
            type="checkbox"
            role="switch"
            className="settings-switch"
            checked={!isOff(account)}
            disabled={!account.key}
            onChange={event => onToggle(account.key!, event.target.checked, account)}
          />
        </label>
      ))}
      {missing.map(key => (
        <label key={key} className="check account-entry" data-enabled="false">
          <Icon name="account" />
          <span className="spacer">
            {key.split('|')[0]!.replace(/^\w+:/, '')} <small>Not listed by omp</small>
          </span>
          <input type="checkbox" role="switch" className="settings-switch" checked={false} onChange={() => onToggle(key, true)} />
        </label>
      ))}
      {allOff && (
        <p className="warn-text" role="status">
          All {name} accounts are off. Requests will fail and Arkride won’t switch to {name}.
        </p>
      )}
    </>
  );
}
