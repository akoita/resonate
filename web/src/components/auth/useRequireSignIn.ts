"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "./AuthProvider";
import { useToast } from "../ui/Toast";

/**
 * For an action that belongs to an account, such as saving to the library.
 * Returns true when the person can go on. When they are signed out it says why
 * an account is needed, opens sign-in and returns false, so nothing is kept in
 * a browser where they would not find it again. While the stored session is
 * still being read the action goes ahead, as nobody knows yet.
 */
export function useRequireSignIn() {
  const { token, sessionChecked, login } = useAuth();
  const { addToast } = useToast();
  const t = useTranslations("Auth");

  return useCallback(
    (reason: "library"): boolean => {
      if (token || !sessionChecked) return true;
      addToast({ type: "info", title: t("signInFirst"), message: t(`needsAccount.${reason}`) });
      void login();
      return false;
    },
    [addToast, login, sessionChecked, t, token],
  );
}
