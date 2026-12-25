"use client";

import { useEffect } from "react";
import { useAuth } from "../auth/AuthProvider";
import { setPersonalUploadsAccount } from "../../lib/personalUploads";

/**
 * In the shell of every page (#3081): files being sent belong to the account
 * that chose them, so sending stops with its session, whatever page is open.
 */
export function PersonalUploadsAccount() {
    const { userId, token, sessionChecked } = useAuth();
    const account = token ? userId : null;
    useEffect(() => {
        if (sessionChecked) setPersonalUploadsAccount(account);
    }, [account, sessionChecked]);
    return null;
}
