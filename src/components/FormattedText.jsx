import { Fragment } from "react";

/*
 * Shows listing text neatly: headings (###), bold (**text**), bullet points (- item)
 * and paragraphs. Text pasted from an AI tool often arrives with these symbols, and
 * sometimes with the line breaks lost, so both cases are handled.
 *
 * Everything is shown as plain React text, never as HTML, so nothing typed here can
 * run as code.
 */

function normalise(text) {
  let t = String(text).replace(/\r\n?/g, "\n");
  if (!t.includes("\n")) {
    // Line breaks were lost: put them back before headings, bold labels and " - " bullets.
    t = t
      .replace(/\s*(#{1,4}\s)/g, "\n$1")
      .replace(/\s+(\*\*[^*]{2,60}\*\*)/g, "\n$1")
      .replace(/\s+-\s+(?=[A-Z0-9])/g, "\n- ");
  }
  return t;
}

function inline(text) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4
      ? <strong key={i}>{part.slice(2, -2)}</strong>
      : <Fragment key={i}>{part.replace(/\*\*/g, "")}</Fragment>
  );
}

export default function FormattedText({ text }) {
  if (!text) return null;

  const blocks = [];
  let list = null;
  let para = [];

  const endPara = () => {
    if (para.length) blocks.push({ type: "p", text: para.join(" ") });
    para = [];
  };
  const endList = () => {
    if (list) blocks.push({ type: "ul", items: list });
    list = null;
  };

  for (const raw of normalise(text).split("\n")) {
    const line = raw.trim();
    if (!line) { endPara(); endList(); continue; }

    const heading = line.match(/^#{1,4}\s+(.*)$/);
    const bullet = line.match(/^(?:[-*•])\s+(.*)$/);

    if (heading) { endPara(); endList(); blocks.push({ type: "h", text: heading[1] }); }
    else if (bullet) { endPara(); (list ??= []).push(bullet[1]); }
    else { endList(); para.push(line); }
  }
  endPara(); endList();

  return (
    <div className="ft">
      {blocks.map((b, i) =>
        b.type === "h" ? <h3 key={i}>{inline(b.text)}</h3>
        : b.type === "ul" ? <ul key={i}>{b.items.map((it, j) => <li key={j}>{inline(it)}</li>)}</ul>
        : <p key={i}>{inline(b.text)}</p>
      )}
    </div>
  );
}
