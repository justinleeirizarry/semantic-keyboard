/** A choice between a few options, set as words: the chosen one in ink with a green underline, the rest muted. */
export default function TextToggle<T extends string>({ label, value, options, onChange, size }: {
  label: string; value: T; size: string;
  options: readonly (readonly [T, string] | readonly [T, string, string])[];
  onChange: (v: T) => void;
}) {
  return (
    <div className={`inline-flex items-center ${size}`} role="group" aria-label={label}>
      {options.map(([v, text, title], i) => (
        <span key={v} className="inline-flex items-center">
          {i > 0 && <span aria-hidden className="px-0.5 text-faint">·</span>}
          <button type="button" aria-pressed={value === v} title={title} onClick={() => onChange(v)}
            className={`px-1.5 py-1 underline-offset-[6px] decoration-2 transition-colors duration-150
                        ${value === v ? "text-foreground font-medium underline decoration-accent" : "text-muted-foreground hover:text-foreground"}`}>
            {text}
          </button>
        </span>
      ))}
    </div>
  );
}
