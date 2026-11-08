export default function NoteDisplay({ note }: { note: string | null }) {
  return (
    <div className="flex items-center justify-center h-[80px] w-[80px] sm:h-[120px] sm:w-[120px] md:h-[180px] md:w-[180px]">
      <div className="text-foreground text-6xl md:text-8xl font-bold tracking-tight">
        {note || "—"}
      </div>
    </div>
  );
}
