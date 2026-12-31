"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { createMyInvitation, getMyInvitations, type InvitationSummary } from "../../lib/api";
import { Button } from "../ui/Button";

type Props = { token: string | null | undefined };

type Mine = Awaited<ReturnType<typeof getMyInvitations>>;

/**
 * #2662: a founding artist can hand a few listener invitations to their fans.
 * Shown only to founding artists; each code is shown once, when it is made.
 */
export default function FoundingArtistInvitationsPanel({ token }: Props) {
  const t = useTranslations("ArtistSettings");
  const [mine, setMine] = useState<Mine | null>(null);
  const [newCode, setNewCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setMine(await getMyInvitations(token));
    } catch {
      setMine(null);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!mine?.eligible) return null;

  const create = async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const created = await createMyInvitation(token);
      setNewCode(created.code);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("invite.failed"));
    } finally {
      setBusy(false);
    }
  };

  const describe = (invitation: InvitationSummary) =>
    invitation.state === "used" ? t("invite.used") : invitation.state === "active" ? t("invite.unused") : invitation.state === "expired" ? t("invite.expired") : t("invite.revoked");

  return (
    <div className="settings-section">
      <div className="settings-section-header">
        <div>
          <h3 className="settings-section-title">{t("invite.title")}</h3>
          <p className="home-subtitle">
            {t("invite.lead", { allowance: mine.allowance })}
          </p>
        </div>
        <Button variant="primary" onClick={() => void create()} disabled={busy || mine.remaining === 0}>
          {mine.remaining === 0 ? t("invite.allUsed") : busy ? t("invite.creating") : t("invite.create", { remaining: mine.remaining })}
        </Button>
      </div>
      {newCode ? (
        <p role="status">
          {t.rich("invite.newCode", { newCode, code: (chunks) => <code>{chunks}</code> })}
        </p>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {mine.invitations.length > 0 ? (
        <ul>
          {mine.invitations.map((invitation) => (
            <li key={invitation.id}>
              <code>…{invitation.codeHint}</code> · {describe(invitation)}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
