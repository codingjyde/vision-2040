import { Wordmark } from "./wordmark";

export interface AccountInfo {
  name: string;
  role: string;
}

interface ShellHeaderProps {
  account: AccountInfo;
  onSignOut?: () => void;
}

// Erwin Ink bar: White wordmark on the left, account information on the right.
export function ShellHeader({ account, onSignOut }: ShellHeaderProps) {
  return (
    <header className="erwin-shell-header erwin-on-ink">
      <div className="erwin-shell-header__inner">
        <Wordmark />
        <div className="erwin-shell-header__account">
          <span className="erwin-shell-header__name">{account.name}</span>
          <span className="erwin-shell-header__role">{account.role}</span>
        </div>
        {onSignOut && (
          <button type="button" className="erwin-shell-header__button" onClick={onSignOut}>
            Sign out
          </button>
        )}
      </div>
    </header>
  );
}
