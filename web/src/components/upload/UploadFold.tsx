import type { ReactNode } from "react";
import styles from "./upload.module.css";

/** A closed section that says in one line what it holds (#3032). */
export function UploadFold({ title, state, children }: { title: ReactNode; state: ReactNode; children: ReactNode }) {
  return (
    <details className={styles.fold}>
      <summary>
        <strong>{title}</strong>
        <small>{state}</small>
      </summary>
      <div className={styles.foldBody}>{children}</div>
    </details>
  );
}
