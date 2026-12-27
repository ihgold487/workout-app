const FORMATTED_NOTE_TOKEN = /(\*\*[\s\S]+?\*\*|\+\+[\s\S]+?\+\+|_[\s\S]+?_)/g;

function formatToken(token, index) {
  if (token.startsWith("**") && token.endsWith("**")) {
    return <strong key={index}>{token.slice(2, -2)}</strong>;
  }

  if (token.startsWith("++") && token.endsWith("++")) {
    return (
      <span key={index} style={{ textDecoration: "underline" }}>
        {token.slice(2, -2)}
      </span>
    );
  }

  if (token.startsWith("_") && token.endsWith("_")) {
    return <em key={index}>{token.slice(1, -1)}</em>;
  }

  return token;
}

export default function ExerciseNoteText({ note }) {
  return <>{String(note || "").split(FORMATTED_NOTE_TOKEN).map(formatToken)}</>;
}
