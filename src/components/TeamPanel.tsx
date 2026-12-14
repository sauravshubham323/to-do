import { useState, type FormEvent } from 'react';
import type { Team, User } from '../types';

interface Props {
  team: Team;
  currentUser: User;
  onInvite: (email: string) => Promise<'added' | 'invited' | null>;
  onRemoveMember: (userId: string) => Promise<void>;
  onCancelInvite: (email: string) => Promise<void>;
  onLeave: () => Promise<void>;
  onDelete: () => Promise<void>;
}

export function TeamPanel({
  team,
  currentUser,
  onInvite,
  onRemoveMember,
  onCancelInvite,
  onLeave,
  onDelete,
}: Props) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const isOwner = team.ownerId === currentUser.id;

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = email.trim();
    if (!value || busy) return;

    setBusy(true);
    setMessage('');
    const result = await onInvite(value);
    setBusy(false);
    if (result) {
      setEmail('');
      setMessage(
        result === 'added'
          ? `${value.toLowerCase()} was added to the team.`
          : `Invite saved. ${value.toLowerCase()} will join after creating an account.`,
      );
    }
  }

  return (
    <section className="team-panel" aria-label={`${team.name} members`}>
      <div className="team-top">
        <div className="team-title">
          <span>Team members</span>
          <span className="team-badge">{team.members.length}</span>
        </div>
        <span className="team-note">Shared workspace · everyone can edit team tasks</span>
      </div>

      <div className="member-list">
        {team.members.map((member) => (
          <span
            key={member.userId}
            className={`member-chip${member.role === 'owner' ? ' owner' : ''}${
              member.userId === currentUser.id ? ' you' : ''
            }`}
          >
            <span className="chip-email">{member.email}</span>
            {member.role === 'owner' && <span className="chip-tag">Host</span>}
            {member.userId === currentUser.id && <span className="chip-tag">You</span>}
            {isOwner && member.role !== 'owner' && (
              <button
                type="button"
                className="chip-x"
                title={`Remove ${member.email}`}
                aria-label={`Remove ${member.email} from the team`}
                onClick={() => onRemoveMember(member.userId)}
              >
                ✕
              </button>
            )}
          </span>
        ))}
      </div>

      {team.invites.length > 0 && (
        <div className="invite-list">
          <span className="team-note">Pending invites</span>
          {team.invites.map((invited) => (
            <span key={invited} className="member-chip invited">
              <span className="chip-email">{invited}</span>
              <span className="chip-tag">Invited</span>
              {isOwner && (
                <button
                  type="button"
                  className="chip-x"
                  title={`Cancel invite for ${invited}`}
                  aria-label={`Cancel invite for ${invited}`}
                  onClick={() => onCancelInvite(invited)}
                >
                  ✕
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {isOwner ? (
        <form className="invite-row" onSubmit={handleInvite}>
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="Add a member by email"
            maxLength={254}
            aria-label="Invite by email"
          />
          <button type="submit" className="mini-btn" disabled={!email.trim() || busy}>
            {busy ? 'Adding…' : 'Invite'}
          </button>
        </form>
      ) : (
        <p className="team-note">Only the host can add or remove members.</p>
      )}

      {message && <p className="team-message">{message}</p>}

      <div className="team-actions">
        {isOwner ? (
          <button type="button" className="link-btn danger-link" onClick={onDelete}>
            Delete team
          </button>
        ) : (
          <button type="button" className="link-btn danger-link" onClick={onLeave}>
            Leave team
          </button>
        )}
      </div>
    </section>
  );
}
