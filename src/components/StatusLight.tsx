/** The model's status as a coloured light; hover it for the words (screen readers get them from the status role). */
export default function StatusLight({ text, error, ready }: { text: string; error: boolean; ready: boolean }) {
  return (
    <span className="group relative -m-1.5 p-1.5 rounded-full">
      <span aria-hidden className={`block size-2.5 rounded-full ${error ? "bg-red-600" : ready ? "bg-ready" : "bg-loading animate-pulse"}`} />
      <span data-testid="status" role="status" className="sr-only">{text}</span>
      <span aria-hidden className="pointer-events-none absolute left-0 top-full mt-1.5 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-xs text-background opacity-0 translate-y-[-2px] transition-[opacity,transform] duration-150 group-hover:opacity-100 group-hover:translate-y-0 z-10">
        {text}
      </span>
    </span>
  );
}
