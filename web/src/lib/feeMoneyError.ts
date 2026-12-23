/** Why an account has nothing to pay the network fee with. */
export type FeeMoneyGap =
  /** Today's welcome money has all been handed out. */
  | "dailyLimit"
  /** We tried to send it and could not. */
  | "notSent"
  /** This account already had its welcome money. */
  | "used"
  /** Sent, but not there yet. */
  | "late"
  /** Nothing more is known. */
  | "missing";

/** The account cannot pay the small network fee. Its message is ready to show. */
export class FeeMoneyMissingError extends Error {
  constructor(readonly gap: FeeMoneyGap = "missing") {
    super("Your account doesn\u2019t have enough for the small network fee. Your Wallet page shows how to add some.");
    this.name = "FeeMoneyMissingError";
  }
}

/** The wallet network's own ways of saying that an account cannot pay the fee. */
export function saysFeeMoneyMissing(message: string): boolean {
  return /\bAA21\b|didn.t pay prefund|sufficient funds to execute the User Operation|insufficient funds for gas/i.test(message);
}
