/** A text with `code`, **bold** names of buttons, and [[keys]]. */
export default function Words({ text, keyLabel = (key) => key }: { text: string; keyLabel?: (key: string) => string }) {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[\[[^\]]+\]\])/).map((part, i) => {
    if (part.startsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>;
    if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>;
    return part.startsWith('[[') ? <kbd key={i}>{keyLabel(part.slice(2, -2))}</kbd> : part;
  });
}
