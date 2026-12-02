import type { HelpBlock } from "../../lib/help/types";
import { HelpAudio } from "./HelpAudio";
import { HelpFigure } from "./HelpFigure";

const CALLOUT_LABEL: Record<"tip" | "note" | "warning", string> = {
  tip: "Tip",
  note: "Note",
  warning: "Important",
};

export function HelpBlocks({ blocks }: { blocks: HelpBlock[] }) {
  return (
    <>
      {blocks.map((block, i) => (
        <HelpBlockView key={i} block={block} />
      ))}
    </>
  );
}

function HelpBlockView({ block }: { block: HelpBlock }) {
  switch (block.kind) {
    case "paragraph":
      return <p className="help-prose">{block.text}</p>;

    case "steps":
      return (
        <ol className="help-steps">
          {block.items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ol>
      );

    case "list":
      return (
        <ul className="help-list">
          {block.items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      );

    case "definitions":
      return (
        <dl className="help-defs">
          {block.items.map((d, i) => (
            <div className="help-defs__row" key={i}>
              <dt className="help-defs__term">{d.term}</dt>
              <dd className="help-defs__desc">{d.description}</dd>
            </div>
          ))}
        </dl>
      );

    case "table":
      return (
        <div className="help-table-wrap">
          <table className="help-table">
            {block.caption ? <caption>{block.caption}</caption> : null}
            <thead>
              <tr>
                {block.columns.map((column, i) => (
                  <th key={i} scope="col">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) =>
                    c === 0 ? (
                      <th key={c} scope="row">
                        {cell}
                      </th>
                    ) : (
                      <td key={c}>{cell}</td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );

    case "subheading":
      return <h3 className="help-subheading">{block.text}</h3>;

    case "callout":
      return (
        <aside className={`help-callout help-callout--${block.tone}`} role="note">
          <p className="help-callout__label">{block.title ?? CALLOUT_LABEL[block.tone]}</p>
          <p className="help-callout__text">{block.text}</p>
        </aside>
      );

    case "figure":
      return <HelpFigure figure={block.figure} />;

    case "audio":
      return <HelpAudio audio={block} />;

    default:
      return null;
  }
}
