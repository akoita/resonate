"use client";

import { useLocale, useTranslations } from "next-intl";
import type { PlatformNotice } from "../../lib/api";
import { formatNoticeEffectiveDate } from "../../lib/platformNotices";

/**
 * #2146: platform notices as rows in the notification bell, each labelled
 * with its category. Presentational so the list can be asserted statically.
 * A notice with a link opens it; one without just marks itself read.
 */
export default function PlatformNoticeItems({
  notices,
  onSelect,
}: {
  notices: readonly PlatformNotice[];
  /**
   * Without it the rows are read-only: plain blocks, no action hint ("Open",
   * "Mark as read"), e.g. an operator's preview of what people will see.
   */
  onSelect?: (notice: PlatformNotice) => void;
}) {
  const t = useTranslations("PlatformNotice");
  const locale = useLocale();
  return (
    <>
      {notices.map((notice) => {
        const effective = formatNoticeEffectiveDate(notice.effectiveAt, t, locale);
        const unread = !notice.readAt;
        const style = {
          ...itemStyle,
          background: unread ? "rgba(255, 255, 255, 0.03)" : "transparent",
        };
        const content = (
          <>
            <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
              <span style={chipStyle}>{t(`category.${notice.category}`)}</span>
              <span style={{ fontWeight: 600, fontSize: "12px" }}>{notice.title}</span>
            </div>
            <div style={bodyStyle}>{notice.body}</div>
            {effective ? <div style={metaStyle}>{effective}</div> : null}
            {onSelect ? (
              <div style={hintStyle}>
                {notice.link ? t("open") : unread ? t("markRead") : notice.kind === "broadcast" ? t("platform") : t("forYou")}
              </div>
            ) : null}
            {unread ? <span aria-label={t("unread")} style={unreadDotStyle} /> : null}
          </>
        );
        return onSelect ? (
          <button key={notice.id} type="button" data-notice-id={notice.id} onClick={() => onSelect(notice)} style={style}>
            {content}
          </button>
        ) : (
          <div key={notice.id} data-notice-id={notice.id} style={{ ...style, cursor: "default" }}>
            {content}
          </div>
        );
      })}
    </>
  );
}

const itemStyle: React.CSSProperties = {
  display: "block",
  width: "100%",
  textAlign: "left",
  color: "inherit",
  font: "inherit",
  border: "none",
  borderBottom: "1px solid rgba(255,255,255,0.04)",
  padding: "10px 24px 10px 14px",
  position: "relative",
  cursor: "pointer",
};

const chipStyle: React.CSSProperties = {
  padding: "1px 6px",
  borderRadius: "999px",
  border: "1px solid rgba(255, 255, 255, 0.23)",
  color: "var(--r-on-surface-variant)",
  fontSize: "9px",
  fontWeight: 700,
  textTransform: "uppercase",
  letterSpacing: "0.04em",
};

const bodyStyle: React.CSSProperties = {
  fontSize: "11px",
  opacity: 0.7,
  marginTop: "4px",
  lineHeight: "1.4",
  overflowWrap: "anywhere",
  whiteSpace: "pre-line",
};

const metaStyle: React.CSSProperties = { fontSize: "10px", opacity: 0.5, marginTop: "4px" };

const hintStyle: React.CSSProperties = { fontSize: "10px", color: "var(--r-on-surface-variant)", marginTop: "6px", fontWeight: 600 };

const unreadDotStyle: React.CSSProperties = {
  position: "absolute",
  top: "50%",
  right: "10px",
  transform: "translateY(-50%)",
  width: "6px",
  height: "6px",
  borderRadius: "50%",
  background: "var(--r-primary)",
};
